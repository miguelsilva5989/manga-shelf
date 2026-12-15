package server

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/hex"
	"fmt"
	"math/big"
	"net"
	"net/http"
	"os"
	"sync"
	"time"
)

// Pairing is enabled only on request from loopback. A short-lived fragment
// grants a single phone a secure, HttpOnly cookie. No key is in the QR code.
type phoneAccess struct {
	mu             sync.Mutex
	server         *http.Server
	token, session string
	expires        time.Time
}

func (p *phoneAccess) close() {
	if p.server != nil {
		p.server.Close()
	}
	p.server = nil
	p.session = ""
	p.token = ""
}

func (p *phoneAccess) revoke(w http.ResponseWriter, r *http.Request) {
	if r.TLS != nil {
		http.NotFound(w, r)
		return
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	p.close()
	reply(w, 200, true)
}

func lanIP() net.IP {
	if ip := net.ParseIP(os.Getenv("SHELF_LAN_IP")); ip != nil && ip.IsPrivate() {
		return ip
	}
	c, err := net.Dial("udp4", "192.0.2.1:80")
	if err != nil {
		return nil
	}
	defer c.Close()
	ip := c.LocalAddr().(*net.UDPAddr).IP
	if !ip.IsPrivate() {
		return nil
	}
	return ip
}

func localCert(ip net.IP) (tls.Certificate, error) {
	k, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return tls.Certificate{}, err
	}
	template := &x509.Certificate{SerialNumber: big.NewInt(time.Now().UnixNano()), IPAddresses: []net.IP{ip}, NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(24 * time.Hour), KeyUsage: x509.KeyUsageDigitalSignature, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}}
	der, err := x509.CreateCertificate(rand.Reader, template, template, k.Public(), k)
	return tls.Certificate{Certificate: [][]byte{der}, PrivateKey: k}, err
}

func (p *phoneAccess) start(app http.Handler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.TLS != nil {
			http.NotFound(w, r)
			return
		}
		p.mu.Lock()
		defer p.mu.Unlock()
		ip := lanIP()
		if ip == nil {
			problem(w, 503, "No private network found.")
			return
		}
		cert, err := localCert(ip)
		if err != nil {
			problem(w, 500, "Could not create certificate.")
			return
		}
		host := net.JoinHostPort(ip.String(), "7481")
		p.close()
		listener, err := net.Listen("tcp4", host)
		if err != nil {
			problem(w, 503, "Could not open the phone port.")
			return
		}
		p.token = rand.Text()
		p.expires = time.Now().Add(5 * time.Minute)
		srv := server(host, nil)
		srv.Handler = secure(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			p.mu.Lock()
			if p.server != srv {
				p.mu.Unlock()
				http.NotFound(w, r)
				return
			}
			if r.Method == "POST" && r.URL.Path == "/connect" && p.token != "" && time.Now().Before(p.expires) && r.Header.Get("X-Pair") == p.token {
				p.token = ""
				p.session = rand.Text()
				http.SetCookie(w, &http.Cookie{Name: "__Host-shelf", Value: p.session, Secure: true, HttpOnly: true, Path: "/", SameSite: http.SameSiteStrictMode, MaxAge: 43200})
				p.mu.Unlock()
				reply(w, 200, true)
				return
			}
			cookie, err := r.Cookie("__Host-shelf")
			allowed := err == nil && p.session != "" && cookie.Value == p.session
			p.mu.Unlock()
			if allowed {
				app.ServeHTTP(w, r)
				return
			}
			if r.Method == "GET" && r.URL.Path == "/" {
				w.Header().Set("Content-Type", "text/html; charset=utf-8")
				fmt.Fprint(w, `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Manga Shelf</title><p style="font:18px system-ui;padding:30px">Scan a new pairing code from Manga Shelf on your computer.</p><script>const token=location.hash.slice(1);history.replaceState(null,"","/");if(token)fetch("/connect",{method:"POST",headers:{"X-Shelf":"1","X-Pair":token}}).then(r=>{if(r.ok)location.reload()})</script>`)
				return
			}
			problem(w, 403, "Pair your phone again from the computer.")
		}), host)
		p.server = srv
		go srv.Serve(tls.NewListener(listener, &tls.Config{Certificates: []tls.Certificate{cert}, MinVersion: tls.VersionTLS12}))
		for _, delay := range []time.Duration{5 * time.Minute, 12 * time.Hour} {
			time.AfterFunc(delay, func() {
				p.mu.Lock()
				defer p.mu.Unlock()
				if p.server == srv && (delay == 12*time.Hour || p.session == "") {
					p.close()
				}
			})
		}
		hash := sha256.Sum256(cert.Certificate[0])
		reply(w, 200, object{"url": "https://" + host + "/#" + p.token, "fingerprint": hex.EncodeToString(hash[:])})
	}
}
