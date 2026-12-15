// Short, spoiler-free introductions. Edition-specific descriptions come from
// the volume's publisher or an exact ISBN lookup.
import { catalogName, type Book } from "./books";
const summaries: Record<string, [string, string]> = {
  oshinoko: [
    "When pop idol Ai Hoshino walks into a rural clinic, a doctor who admires her gets an unexpected glimpse behind the scenes of Japan’s entertainment industry.",
    "Cuando la estrella del pop Ai Hoshino entra en una clínica rural, un médico que la admira descubre el lado oculto del espectáculo japonés.",
  ],
  frierenbeyondjourneysend: [
    "After the heroes return home, the elf Frieren sets out to understand the human friends whose lives seemed so short beside her own.",
    "Tras volver de su aventura, la elfa Frieren emprende un viaje para comprender a sus amigos humanos, cuyas vidas fueron tan breves comparadas con la suya.",
  ],
  berserkdeluxe: [
    "Guts, a wandering swordsman, fights to survive a world of human ambition and supernatural horror.",
    "Guts, un espadachín errante, lucha por sobrevivir en un mundo de ambición humana y horror sobrenatural.",
  ],
  chainsawman: [
    "A devil hunter drowning in debt makes a pact with his faithful chainsaw devil, Pochita.",
    "Un cazador de demonios endeudado hace un pacto con Pochita, su fiel demonio motosierra.",
  ],
  dandadan: [
    "Two classmates try to settle a debate about ghosts and aliens. Both get more proof than they wanted.",
    "Dos compañeros intentan zanjar un debate sobre fantasmas y extraterrestres. Ambos consiguen más pruebas de las que querían.",
  ],
  darlinginthefranxx: [
    "Children raised to pilot giant machines in pairs begin to question the society that trained them.",
    "Unos jóvenes criados para pilotar máquinas gigantes en pareja empiezan a cuestionar la sociedad que los entrenó.",
  ],
  donttoywithmemissnagatoro: [
    "An introverted art student finds his quiet routine disrupted by an outspoken younger schoolmate.",
    "La tranquila rutina de un estudiante de arte introvertido cambia al conocer a una compañera muy directa.",
  ],
  elfenlied: [
    "An escape from a research facility brings a mysterious girl with dangerous powers into a seaside household.",
    "Una fuga de un centro de investigación lleva a una joven con poderes peligrosos a un hogar junto al mar.",
  ],
  firepunch: [
    "In a frozen world, Agni’s ability to regenerate turns a terrible curse into a quest for revenge.",
    "En un mundo helado, la capacidad de regeneración de Agni convierte una maldición en una búsqueda de venganza.",
  ],
  goldenkamuy: [
    "A veteran and an Ainu hunter follow a trail of coded clues across Hokkaido in search of stolen gold.",
    "Un veterano y una cazadora ainu siguen pistas cifradas por Hokkaido en busca de un tesoro robado.",
  ],
  goodbyeeri: [
    "A boy uses his camera to cope with loss, then meets a girl who wants him to make another film.",
    "Un chico usa su cámara para afrontar una pérdida y conoce a una joven que quiere que haga otra película.",
  ],
  goodnightpunpun: [
    "Punpun grows up trying to make sense of an unstable home, first love and his own changing hopes.",
    "Punpun crece intentando comprender su hogar inestable, su primer amor y sus propias ilusiones.",
  ],
  hellsingdeluxe: [
    "The Hellsing organization defends Britain from supernatural threats with the help of a vampire named Alucard.",
    "La organización Hellsing defiende Gran Bretaña de amenazas sobrenaturales con la ayuda del vampiro Alucard.",
  ],
  jojosbizarreadventurepart1: [
    "Jonathan Joestar’s life in Victorian England changes when his family takes in the ambitious Dio Brando.",
    "La vida de Jonathan Joestar en la Inglaterra victoriana cambia cuando su familia acoge al ambicioso Dio Brando.",
  ],
  komicantcommunicate: [
    "With Tadano’s help, the admired but intensely shy Komi sets out to make a hundred friends.",
    "Con ayuda de Tadano, la admirada pero tímida Komi se propone hacer cien amigos.",
  ],
  lookback: [
    "Two young artists who draw for their school paper find friendship and rivalry in making manga together.",
    "Dos jóvenes dibujantes del periódico escolar descubren la amistad y la rivalidad al crear manga juntas.",
  ],
  lordofmysteries: [
    "A man awakens as Klein Moretti and investigates a world of machinery, rituals and secret societies.",
    "Un hombre despierta como Klein Moretti e investiga un mundo de máquinas, rituales y sociedades secretas.",
  ],
  magusofthelibrary: [
    "A boy excluded from his town’s library meets a group of traveling librarians who open up a world of magic and books.",
    "Un niño excluido de la biblioteca de su pueblo conoce a unas bibliotecarias viajeras que le abren un mundo de libros y magia.",
  ],
  mydressupdarling: [
    "A doll maker’s apprentice and a cosplay enthusiast strike up a friendship over their first costume project.",
    "Un aprendiz de artesano de muñecas y una aficionada al cosplay entablan amistad al crear juntos su primer disfraz.",
  ],
  nuesexorcist: [
    "A student who can see spirits encounters a mysterious presence in a room at his new school.",
    "Un alumno capaz de ver espíritus encuentra una presencia misteriosa en una sala de su nuevo instituto.",
  ],
  onepunchman: [
    "Saitama can defeat any opponent with one punch. Finding a challenge is considerably harder.",
    "Saitama puede derrotar a cualquier rival de un solo puñetazo. Encontrar un desafío resulta mucho más difícil.",
  ],
  parallelparadise: [
    "Yota finds himself in a fantasy realm populated by women and threatened by a mysterious curse.",
    "Yota llega a un reino fantástico habitado por mujeres y amenazado por una misteriosa maldición.",
  ],
  pleaseputthemontakaminesan: [
    "A classmate discovers that the seemingly perfect student council president can rewrite recent events.",
    "Un compañero descubre que la presidenta del consejo estudiantil puede cambiar lo que acaba de suceder.",
  ],
  pluto: [
    "Robot detective Gesicht investigates a series of killings that connect some of the world’s most advanced robots.",
    "El detective robot Gesicht investiga unos asesinatos que vinculan a varios de los robots más avanzados del mundo.",
  ],
  shikimorisnotjustacutie: [
    "The accident-prone Izumi keeps discovering a remarkably cool side to his girlfriend Shikimori.",
    "Izumi, propenso a los accidentes, descubre una y otra vez el lado más intrépido de su novia Shikimori.",
  ],
  sololeveling: [
    "A hunter at the bottom of the rankings survives a disastrous dungeon raid and gains a unique way to grow stronger.",
    "Un cazador de rango bajo sobrevive a una incursión desastrosa y descubre una forma única de hacerse más fuerte.",
  ],
  spyxfamily: [
    "A spy builds a cover family for a mission, unaware that his wife and daughter have secrets of their own.",
    "Un espía forma una familia de tapadera para una misión sin saber que su esposa y su hija también guardan secretos.",
  ],
  theartofstalker2heartofchornobyl: [
    "Concept art and design studies explore how the artists built the landscapes, settlements and inhabitants of the Zone.",
    "Ilustraciones y estudios de diseño muestran cómo los artistas crearon los paisajes, asentamientos y habitantes de la Zona.",
  ],
  thefable: [
    "A professional hitman must spend a year living quietly in Osaka, a task far outside his usual expertise.",
    "Un asesino profesional debe pasar un año viviendo tranquilamente en Osaka, una tarea muy alejada de su especialidad.",
  ],
  vinlandsagadeluxe: [
    "Thorfinn’s pursuit of revenge takes him across a Viking world of shifting loyalties and dreams of a distant land.",
    "La sed de venganza de Thorfinn lo lleva por un mundo vikingo de lealtades cambiantes y sueños de tierras lejanas.",
  ],
  witchhatatelierkitchen: [
    "After their apprentices go to sleep, two witches turn their magic and imagination to late-night cooking.",
    "Cuando sus aprendices se duermen, dos magos usan su magia e imaginación para cocinar de madrugada.",
  ],
};
export function introduction(book: Book, locale: string) {
  const key = catalogName(book.title);
  const kind =
    key === "lordofmysteries"
      ? "Novel"
      : key === "sololeveling"
        ? "Manhwa"
        : key.startsWith("theartofstalker")
          ? "Art book"
          : "Manga";
  if ((book.kind || "Manga") !== kind || !Object.hasOwn(summaries, key)) return;
  return summaries[key][locale === "es" ? 1 : 0];
}
