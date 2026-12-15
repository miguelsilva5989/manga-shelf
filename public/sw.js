self.addEventListener("push", (event) => {
  const { body, tag } = event.data.json();
  event.waitUntil(
    self.registration.showNotification("Manga Shelf", {
      body,
      tag,
      icon: "/192.png",
    }),
  );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(clients.openWindow("/#notifications"));
});
