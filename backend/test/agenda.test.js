const test = require("node:test");
const assert = require("node:assert/strict");
const { calculerCreneaux, depuisParis, versParis } = require("../src/lib/agenda");

const reglages = { dureeMin: 60, pauseMin: 15, delaiMinHeures: 24, horizonJours: 7 };
const base = {
  reglages,
  plages: [{ jour: "MARDI", debutMin: 540, finMin: 720 }], // mardi 9h-12h
  indisponibilites: [],
  reservations: [],
  maintenant: new Date("2027-01-04T08:00:00Z"), // lundi 9h à Paris
};
const heures = (options) => calculerCreneaux({ ...base, ...options }).map((c) => c.heure);
const rdv = (heureUtc, statut, expireLe = null) => ({
  debut: new Date(`2027-01-05T${heureUtc}:00Z`),
  fin: new Date(Date.parse(`2027-01-05T${heureUtc}:00Z`) + 3600000),
  statut,
  expireLe,
});

test("conversion heure de Paris en hiver, en été et aux changements d'heure", () => {
  assert.equal(depuisParis("2027-01-05", 540).toISOString(), "2027-01-05T08:00:00.000Z");
  assert.equal(depuisParis("2027-07-06", 540).toISOString(), "2027-07-06T07:00:00.000Z");
  for (const jour of ["2027-03-28", "2027-10-31"]) {
    assert.deepEqual(versParis(depuisParis(jour, 540)), { jour, heure: "09:00" });
    assert.deepEqual(versParis(depuisParis(jour, 0)), { jour, heure: "00:00" });
  }
});

test("découpe la plage en séances séparées par la pause", () => {
  assert.deepEqual(heures(), ["09:00", "10:15"]);
});

test("respecte le délai minimum et l'absence d'horaires", () => {
  assert.deepEqual(heures({ maintenant: new Date("2027-01-04T08:30:00Z") }), ["10:15"]);
  assert.deepEqual(heures({ plages: [] }), []);
});

test("ne propose jamais un créneau réservé ou en cours de paiement", () => {
  const plusTard = new Date("2027-01-04T08:30:00Z");
  const avant = new Date("2027-01-04T07:30:00Z");
  assert.deepEqual(heures({ reservations: [rdv("08:00", "CONFIRMEE")] }), ["10:15"]);
  assert.deepEqual(heures({ reservations: [rdv("08:00", "EN_ATTENTE_PAIEMENT", plusTard)] }), ["10:15"]);
  assert.deepEqual(heures({ reservations: [rdv("08:00", "EN_ATTENTE_PAIEMENT", avant)] }), ["09:00", "10:15"]);
  assert.deepEqual(heures({ reservations: [rdv("08:00", "ANNULEE")] }), ["09:00", "10:15"]);
});

test("retire les jours d'absence", () => {
  const absence = { debut: depuisParis("2027-01-05", 0), fin: depuisParis("2027-01-06", 0) };
  assert.deepEqual(heures({ indisponibilites: [absence] }), []);
});
