const test = require("node:test");
const assert = require("node:assert/strict");
const { creerIcs } = require("../src/lib/ics");

test("fichier .ics : lignes courtes et champs du formulaire neutralisés", () => {
  const ics = creerIcs({
    prenom: "Zoé\r\nBEGIN:VEVENT",
    nom: "É".repeat(100),
    email: "zoe@example.com",
    nomOffre: "Pack, test; 1",
    nombreSeances: 1,
    lieu: "DOMICILE",
    adresseSeance: "3 rue des Lilas, 79000 Niort",
    reservations: [{ id: "r1", debut: new Date("2027-01-05T08:00:00Z"), fin: new Date("2027-01-05T09:00:00Z") }],
  });
  assert.ok(ics.split("\r\n").every((l) => Buffer.byteLength(l) <= 75));
  assert.equal(ics.match(/^BEGIN:VEVENT/gm).length, 1, "pas d'événement injecté");
  const deplie = ics.replace(/\r\n /g, "");
  assert.ok(deplie.includes("DTSTART:20270105T080000Z\r\nDTEND:20270105T090000Z"));
  assert.ok(deplie.includes("LOCATION:3 rue des Lilas\\, 79000 Niort"));
  assert.ok(deplie.includes("Pack\\, test\\; 1"));
});
