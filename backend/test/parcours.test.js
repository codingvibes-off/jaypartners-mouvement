// Parcours complet de réservation et de paiement. Nécessite une base VIDE dédiée :
//   TEST_DATABASE_URL=postgresql://localhost:5432/<nom>_test npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn, execFileSync } = require("child_process");
const Stripe = require("stripe");
const jwt = require("jsonwebtoken");

const url = process.env.TEST_DATABASE_URL;
const racine = path.join(__dirname, "..");
const SECRET_WEBHOOK = "whsec_test";

test("parcours de réservation et de paiement", { skip: !url && "TEST_DATABASE_URL non défini" }, async (t) => {
  assert.match(new URL(url).pathname, /_test$/, "le nom de la base de test doit finir par _test");
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), "jaypartners-"));
  const env = {
    ...process.env,
    DATABASE_URL: url,
    PORT: "3056",
    NODE_ENV: "test",
    JWT_SECRET: "x".repeat(40),
    STRIPE_SECRET_KEY: "sk_test_faux",
    STRIPE_WEBHOOK_SECRET: SECRET_WEBHOOK,
    RESEND_API_KEY: "faux",
    EMAIL_EXPEDITEUR: "JayPartners <test@example.com>",
    EMAIL_ADMIN: "admin@example.com",
    FAUX_SERVICES_DIR: dossier,
    CLOUDFLARE_ACCOUNT_ID: "faux",
    CLOUDFLARE_STREAM_API_TOKEN: "faux",
  };
  execFileSync("npx", ["prisma", "migrate", "deploy"], { cwd: racine, env, stdio: "pipe" });
  const { PrismaClient } = require("@prisma/client");
  const prisma = new PrismaClient({ datasources: { db: { url } } });
  const serveur = spawn("node", ["-r", "./test/aide/faux-services.js", "src/server.js"], {
    cwd: racine,
    env,
    stdio: ["ignore", "ignore", process.env.DEBUG ? "inherit" : "ignore"],
  });
  t.after(async () => {
    serveur.kill();
    await prisma.$disconnect();
    fs.rmSync(dossier, { recursive: true });
  });

  const api = "http://localhost:3056/api";
  const attendre = async (condition, quoi) => {
    for (let i = 0; i < 80; i++) {
      const valeur = await Promise.resolve(condition()).catch(() => null);
      if (valeur) return valeur;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.fail(`délai dépassé : ${quoi}`);
  };
  await attendre(async () => (await fetch(`${api}/health`)).ok, "démarrage");

  const lire = (nom) => {
    const fichier = path.join(dossier, nom);
    return fs.existsSync(fichier) ? fs.readFileSync(fichier, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [];
  };
  // Une adresse IP par appel : la limite de débit (testée à part) ne gêne pas les scénarios.
  let ip = 1;
  const appel = async (methode, chemin, corps, entetes = {}) => {
    const r = await fetch(api + chemin, {
      method: methode,
      headers: { "Content-Type": "application/json", "X-Forwarded-For": `10.0.0.${ip++}`, ...entetes },
      body: corps && JSON.stringify(corps),
    });
    const contenu = r.headers.get("content-type")?.includes("json") ? await r.json() : null;
    return { statut: r.status, corps: contenu, reponse: r };
  };
  const libres = async () => (await appel("GET", "/coaching/creneaux")).corps.creneaux;
  const commander = (offreId, creneaux, plus = {}) =>
    appel("POST", "/coaching/commandes", {
      offreId,
      creneaux: creneaux.map((c) => c.debut),
      prenom: "Zoé",
      nom: "<b>Dupont</b>",
      email: "Zoe@Example.com",
      telephone: "06 00 00 00 00",
      lieu: "FITNESS_PARK",
      cgv: true,
      ...plus,
    });
  const derniere = () => {
    const { id, params } = lire("sessions.jsonl").at(-1);
    const retour = new URL(params.success_url);
    return { id, params, commandeId: params.metadata.commandeId, jeton: retour.searchParams.get("jeton") };
  };
  const objetSession = (s, plus = {}) => ({
    id: s.id,
    object: "checkout.session",
    payment_status: "paid",
    amount_total: s.params.line_items[0].price_data.unit_amount,
    currency: "eur",
    payment_intent: `pi_${s.id}`,
    metadata: s.params.metadata,
    customer_details: { address: { line1: "1 rue du Test", postal_code: "79000", city: "Niort", country: "FR" } },
    ...plus,
  });
  const webhook = async (type, objet, secret = SECRET_WEBHOOK) => {
    const payload = JSON.stringify({ id: "evt_test", object: "event", type, data: { object: objet } });
    const signature = Stripe.webhooks.generateTestHeaderString({ payload, secret });
    const r = await fetch(`${api}/achats/webhook`, {
      method: "POST",
      headers: { "stripe-signature": signature, "Content-Type": "application/json" },
      body: payload,
    });
    return r.status;
  };
  const statut = async (s) => (await appel("GET", `/coaching/commandes/${s.commandeId}?jeton=${s.jeton}`)).corps;
  const emailsDe = (commandeId, etat) =>
    prisma.emailCommande.findMany({ where: { commandeId, statut: etat } });

  await prisma.plageHoraire.createMany({
    data: ["LUNDI", "MARDI", "MERCREDI", "JEUDI", "VENDREDI"].map((jour) => ({ jour, debutMin: 540, finMin: 1020 })),
  });

  await t.test("refuse les demandes incorrectes", async () => {
    const c = await libres();
    const pack = "pratique-ta-discipline";
    assert.equal((await commander(pack, c.slice(0, 1))).statut, 400, "trop peu de créneaux");
    assert.equal((await commander(pack, c.slice(0, 3))).statut, 400, "trop de créneaux");
    assert.equal((await commander(pack, [c[0], c[0]])).statut, 400, "même créneau deux fois");
    assert.equal((await commander(pack, c.slice(0, 2), { cgv: false })).statut, 400, "CGV non acceptées");
    assert.equal((await commander(pack, c.slice(0, 2), { email: "invalide" })).statut, 400, "e-mail");
    assert.equal((await commander(pack, c.slice(0, 2), { lieu: undefined })).statut, 400, "lieu manquant");
    assert.equal((await commander(pack, c.slice(0, 2), { lieu: "AILLEURS" })).statut, 400, "lieu inconnu");
    assert.equal((await commander(pack, c.slice(0, 2), { lieu: "DOMICILE" })).statut, 400, "adresse manquante");
    assert.equal((await commander("inconnue", c.slice(0, 1))).statut, 404, "offre");
    assert.equal((await commander("decouvrir-ton-potentiel", [{ debut: "2099-01-01T03:00:00Z" }])).statut, 409, "hors agenda");
    assert.equal(await prisma.commande.count(), 0);
  });

  const packs = [["decouvrir-ton-potentiel", 1, 6000], ["pratique-ta-discipline", 2, 9000], ["transforme-ton-quotidien", 4, 18000]];
  for (const [offreId, nombre, prix] of packs) {
    await t.test(`achat de ${nombre} séance(s) à ${prix / 100} €, sans compte`, async () => {
      const choix = (await libres()).slice(0, nombre);
      const emailsAvant = lire("emails.jsonl").length;
      const domicile = nombre === 2 ? { lieu: "DOMICILE", adresseSeance: "3 rue des Lilas, 79000 Niort" } : {};
      const r = await commander(offreId, choix, { prixCentimes: 1, montantCentimes: 1, ...domicile });
      assert.equal(r.statut, 201);
      const s = derniere();
      assert.equal(s.params.line_items[0].price_data.unit_amount, prix, "prix fixé par le serveur");
      assert.equal("payment_method_types" in s.params, false);
      const restants = (await libres()).map((c) => c.debut);
      assert.ok(choix.every((c) => !restants.includes(c.debut)), "créneaux bloqués pendant le paiement");
      assert.equal((await commander(offreId, choix)).statut, 409, "créneau déjà pris");

      assert.equal((await statut(s)).statut, "EN_ATTENTE", "revenir sur la page ne vaut pas paiement");
      assert.equal(await webhook("checkout.session.completed", objetSession(s), "whsec_faux"), 400, "signature fausse");
      assert.equal((await statut(s)).statut, "EN_ATTENTE");
      await webhook("checkout.session.completed", objetSession(s, { amount_total: 1 }));
      assert.equal((await statut(s)).statut, "EN_ATTENTE", "montant incorrect refusé");

      const codes = await Promise.all([1, 2, 3].map(() => webhook("checkout.session.completed", objetSession(s))));
      assert.deepEqual(codes, [200, 200, 200]);
      await attendre(async () => (await emailsDe(s.commandeId, "ENVOYE")).length === 2, "e-mails");
      await webhook("checkout.session.completed", objetSession(s)); // rejoué plus tard
      const fin = await statut(s);
      assert.equal(fin.statut, "PAYE");
      assert.equal(fin.montantPayeCentimes, prix);
      assert.equal(fin.rendezVous.length, nombre);
      assert.equal(await prisma.facture.count({ where: { commandeId: s.commandeId } }), 1, "une seule facture");
      assert.equal(await prisma.reservation.count({ where: { commandeId: s.commandeId, statut: "CONFIRMEE" } }), nombre);

      const emails = lire("emails.jsonl").slice(emailsAvant);
      assert.equal(emails.length, 2, "ni doublon ni oubli");
      const admin = emails.find((e) => e.to[0] === "admin@example.com");
      const client = emails.find((e) => e.to[0] === "zoe@example.com");
      assert.equal(admin.subject, "Nouvelle réservation – JayPartners");
      assert.ok(admin.html.includes(`pi_${s.id}`) && admin.html.includes("06 00 00 00 00"));
      assert.ok(!admin.html.includes("<b>Dupont"), "HTML du formulaire échappé");
      const lieu = nombre === 2 ? "3 rue des Lilas" : "600 Avenue de Paris";
      assert.ok(admin.html.includes(lieu) && client.html.includes(lieu), "lieu dans les deux e-mails");
      assert.ok(admin.attachments[0].filename.endsWith(".ics"));
      const ics = Buffer.from(admin.attachments[0].content, "base64").toString();
      const debuts = [...ics.matchAll(/^DTSTART:(\S+)/gm)].map((x) => x[1]);
      assert.deepEqual(debuts, choix.map((x) => x.debut.replace(/[-:]|\.\d{3}/g, "")), "un événement par séance");
      assert.match(ics.replace(/\r\n /g, ""), new RegExp(`LOCATION:.*${lieu}`));
      assert.equal(client.subject, "Confirmation de votre coaching – JayPartners");
      const pdf = Buffer.from(client.attachments[0].content, "base64");
      assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
      const telecharge = await fetch(`${api}/coaching/commandes/${s.commandeId}/facture?jeton=${s.jeton}`);
      assert.deepEqual(Buffer.from(await telecharge.arrayBuffer()), pdf, "même facture par e-mail et sur le site");
      assert.equal((await appel("GET", `/coaching/commandes/${s.commandeId}/facture?jeton=faux`)).statut, 404);
      if (process.env.SORTIE_TEST) {
        fs.writeFileSync(path.join(process.env.SORTIE_TEST, `facture-${nombre}.pdf`), pdf);
        fs.writeFileSync(path.join(process.env.SORTIE_TEST, `rdv-${nombre}.ics`), ics);
        fs.writeFileSync(path.join(process.env.SORTIE_TEST, `client-${nombre}.html`), client.html);
        fs.writeFileSync(path.join(process.env.SORTIE_TEST, `admin-${nombre}.html`), admin.html);
      }
    });
  }

  await t.test("numéros de facture uniques et sans trou", async () => {
    const numeros = (await prisma.facture.findMany({ orderBy: { numero: "asc" } })).map((f) => f.numero.slice(-4));
    assert.deepEqual(numeros, ["0001", "0002", "0003"]);
  });

  await t.test("deux clients simultanés : un seul obtient le créneau", async () => {
    const [c] = await libres();
    const r = await Promise.all([1, 2, 3, 4].map((i) => commander("decouvrir-ton-potentiel", [c], { email: `c${i}@example.com` })));
    assert.deepEqual(r.map((x) => x.statut).sort(), [201, 409, 409, 409]);
  });

  await t.test("abandon : reprise possible, puis créneaux libérés", async () => {
    const [c] = await libres();
    await commander("decouvrir-ton-potentiel", [c]);
    const s = derniere();
    const base = `/coaching/commandes/${s.commandeId}`;
    assert.ok((await appel("POST", `${base}/reprendre?jeton=${s.jeton}`)).corps.url.endsWith(s.id));
    assert.equal((await appel("POST", `${base}/abandonner?jeton=${s.jeton}`)).statut, 204);
    assert.equal((await statut(s)).statut, "ECHOUE");
    assert.ok((await libres()).some((x) => x.debut === c.debut));
    assert.equal((await appel("POST", `${base}/reprendre?jeton=${s.jeton}`)).statut, 409);
  });

  await t.test("session expirée ou paiement différé refusé : aucun rendez-vous", async () => {
    for (const type of ["checkout.session.expired", "checkout.session.async_payment_failed"]) {
      const [c] = await libres();
      await commander("decouvrir-ton-potentiel", [c]);
      const s = derniere();
      if (type.includes("async")) {
        await webhook("checkout.session.completed", objetSession(s, { payment_status: "unpaid" }));
        assert.equal((await statut(s)).statut, "EN_ATTENTE");
      }
      await webhook(type, objetSession(s, { payment_status: "unpaid" }));
      assert.equal((await statut(s)).statut, "ECHOUE");
      assert.ok((await libres()).some((x) => x.debut === c.debut));
    }
  });

  await t.test("blocage expiré puis paiement tardif", async () => {
    const [c] = await libres();
    const expirer = (id) =>
      prisma.reservation.updateMany({ where: { commandeId: id }, data: { expireLe: new Date(Date.now() - 1000) } });
    await commander("decouvrir-ton-potentiel", [c]);
    const premier = derniere();
    await expirer(premier.commandeId);
    assert.ok((await libres()).some((x) => x.debut === c.debut), "créneau libéré automatiquement");
    await commander("decouvrir-ton-potentiel", [c], { email: "second@example.com" });
    const second = derniere();
    assert.notEqual(second.id, premier.id);

    assert.equal(await webhook("checkout.session.completed", objetSession(premier)), 200);
    assert.equal((await statut(premier)).statut, "REMBOURSE", "créneau repris : remboursé");
    assert.equal(lire("remboursements.jsonl").at(-1).params.payment_intent, `pi_${premier.id}`);
    await attendre(async () => (await emailsDe(premier.commandeId, "ENVOYE")).length === 2, "e-mails d'excuse");
    assert.equal(await prisma.facture.count({ where: { commandeId: premier.commandeId } }), 0);

    await expirer(second.commandeId);
    await webhook("checkout.session.completed", objetSession(second));
    assert.equal((await statut(second)).statut, "PAYE", "créneau encore libre : confirmé");
  });

  await t.test("remboursement depuis Stripe : séances à venir annulées", async () => {
    const commande = await prisma.commande.findFirst({ where: { nombreSeances: 4, statut: "PAYE" } });
    const charge = { object: "charge", payment_intent: commande.stripePaymentIntentId };
    await webhook("charge.refunded", { ...charge, amount_refunded: 1000, refunded: false });
    assert.equal((await prisma.commande.findUnique({ where: { id: commande.id } })).statut, "PAYE");
    await webhook("charge.refunded", { ...charge, amount_refunded: 18000, refunded: true });
    assert.equal((await prisma.commande.findUnique({ where: { id: commande.id } })).statut, "REMBOURSE");
    assert.equal(await prisma.reservation.count({ where: { commandeId: commande.id, statut: "CONFIRMEE" } }), 0);
  });

  await t.test("panne Stripe : les créneaux ne restent pas bloqués", async () => {
    const [c] = await libres();
    fs.writeFileSync(path.join(dossier, "stripe-en-panne"), "");
    assert.equal((await commander("decouvrir-ton-potentiel", [c])).statut, 502);
    fs.rmSync(path.join(dossier, "stripe-en-panne"));
    assert.ok((await libres()).some((x) => x.debut === c.debut));
  });

  await t.test("panne d'e-mail : signalée à l'admin puis relancée", async () => {
    await prisma.user.create({ data: { id: "a", email: "a@example.com", prenom: "A", role: "ADMIN" } });
    const admin = { Authorization: `Bearer ${jwt.sign({ id: "a" }, env.JWT_SECRET)}` };
    fs.writeFileSync(path.join(dossier, "resend-en-panne"), "");
    await commander("decouvrir-ton-potentiel", (await libres()).slice(0, 1));
    const s = derniere();
    assert.equal(await webhook("checkout.session.completed", objetSession(s)), 200);
    await attendre(
      async () => (await prisma.emailCommande.count({ where: { commandeId: s.commandeId, erreur: { not: null } } })) === 2,
      "échecs enregistrés",
    );
    assert.equal((await statut(s)).statut, "PAYE", "la réservation reste valable");
    const agenda = (await appel("GET", "/admin/agenda", null, admin)).corps;
    const ligne = agenda.commandes.find((c) => c.id === s.commandeId);
    assert.equal(ligne.emailsNonEnvoyes, 2);
    assert.equal(ligne.seancesRestantes, 1);
    assert.equal(ligne.email, "zoe@example.com");
    const rdv = agenda.reservations.find((r) => r.commandeId === s.commandeId);
    assert.equal(rdv.commande.nomOffre, "Découvrir ton potentiel");
    fs.rmSync(path.join(dossier, "resend-en-panne"));
    assert.equal((await appel("POST", `/admin/agenda/commandes/${s.commandeId}/renvoyer-emails`, {}, admin)).statut, 204);
    assert.equal((await emailsDe(s.commandeId, "ENVOYE")).length, 2);

    assert.equal((await appel("POST", `/admin/agenda/reservations/${rdv.id}/annuler`, {}, admin)).statut, 204);
    assert.ok((await libres()).some((x) => x.debut === rdv.debut), "client retiré : créneau de nouveau libre");
    const avis = await attendre(() => lire("emails.jsonl").find((e) => e.subject.includes("annulée")), "e-mail d'annulation");
    assert.deepEqual([avis.to[0], avis.reply_to], ["zoe@example.com", "admin@example.com"]);
    if (process.env.SORTIE_TEST) fs.writeFileSync(path.join(process.env.SORTIE_TEST, "annulation.html"), avis.html);
    assert.equal((await appel("POST", `/admin/agenda/reservations/${rdv.id}/annuler`, {}, admin)).statut, 404);
    assert.equal(lire("emails.jsonl").filter((e) => e.subject.includes("annulée")).length, 1, "un seul avis");
    await prisma.emailCommande.updateMany({ where: { reservationId: rdv.id }, data: { statut: "ECHEC" } });
    assert.equal((await appel("GET", "/admin/agenda", null, admin)).corps.annulationsNonPrevenues[0].email, "zoe@example.com");
  });

  await t.test("mouvements : création, vidéo, titre modifié et séances", async () => {
    const admin = { Authorization: `Bearer ${jwt.sign({ id: "a" }, env.JWT_SECRET)}` };
    const [s1, s2] = await Promise.all(["A", "B"].map((titre) => prisma.seance.create({ data: { titre } })));
    const ancien = await prisma.mouvement.create({ data: { nom: "Ancien" } });
    await prisma.seanceMouvement.create({ data: { seanceId: s1.id, mouvementId: ancien.id, ordre: 5 } });
    const donnees = {
      nom: " Pont fessier ",
      muscleprincipal: "fessiers",
      niveau: "DEBUTANT",
      materiel: ["Tapis"],
      dureeConseillee: 45,
      seanceIds: [s1.id],
    };
    assert.equal((await appel("POST", "/mouvements", donnees)).statut, 401, "réservé aux admins");
    assert.equal((await appel("POST", "/mouvements", { ...donnees, nom: " " }, admin)).statut, 400, "nom vide");
    assert.equal((await appel("POST", "/mouvements", { ...donnees, niveau: "EXPERT" }, admin)).statut, 400);
    const cree = await appel("POST", "/mouvements", { ...donnees, cfStreamStatus: "ready" }, admin);
    assert.equal(cree.statut, 201);
    assert.equal(cree.corps.nom, "Pont fessier");
    assert.equal(cree.corps.cfStreamStatus, null, "statut vidéo non modifiable par le formulaire");
    const { id } = cree.corps;
    const lien = await prisma.seanceMouvement.findFirst({ where: { mouvementId: id } });
    assert.deepEqual([lien.seanceId, lien.ordre], [s1.id, 6], "ajouté à la fin de la séance");

    assert.ok((await appel("POST", `/mouvements/${id}/video-upload-url`, {}, admin)).corps.uploadURL);
    assert.equal((await appel("GET", `/mouvements/${id}/video-status`, null, admin)).corps.cfStreamStatus, "ready");

    const modifie = await appel("PUT", `/mouvements/${id}`, { ...donnees, nom: "Hip thrust", seanceIds: [s1.id, s2.id] }, admin);
    assert.equal(modifie.corps.nom, "Hip thrust");
    assert.equal(modifie.corps.cfStreamUid, "uid_test", "la vidéo est conservée");
    assert.deepEqual((await appel("GET", `/mouvements/${id}/seances`, null, admin)).corps.sort(), [s1.id, s2.id].sort());
    assert.equal((await prisma.seanceMouvement.findUnique({ where: { id: lien.id } })).ordre, 6, "ordre conservé");
    await appel("PUT", `/mouvements/${id}`, { ...donnees, seanceIds: [s2.id] }, admin);
    assert.deepEqual((await appel("GET", `/mouvements/${id}/seances`, null, admin)).corps, [s2.id]);
    assert.equal((await appel("PUT", "/mouvements/inconnu", donnees, admin)).statut, 404);
  });

  await t.test("clients : comptés sans les paiements abandonnés, âge modifiable", async () => {
    const admin = { Authorization: `Bearer ${jwt.sign({ id: "a" }, env.JWT_SECRET)}` };
    const clients = async () => (await appel("GET", "/admin/agenda", null, admin)).corps.clients;
    const trouver = async (email) => (await clients()).find((c) => c.email === email);
    const [c] = await libres();
    const email = "age@example.com";
    assert.equal((await commander("decouvrir-ton-potentiel", [c], { anneeNaissance: 2999 })).statut, 400);
    assert.equal((await commander("decouvrir-ton-potentiel", [c], { email, anneeNaissance: 1990 })).statut, 201);
    assert.equal(await trouver(email), undefined, "pas encore client avant paiement");
    await webhook("checkout.session.completed", objetSession(derniere()));
    const client = await trouver(email);
    assert.equal(client.anneeNaissance, 1990);
    const modifier = (anneeNaissance) => appel("PUT", `/admin/agenda/clients/${client.id}`, { anneeNaissance }, admin);
    assert.equal((await modifier(1800)).statut, 400);
    assert.equal((await modifier(1985)).statut, 204);
    assert.equal((await trouver(email)).anneeNaissance, 1985);
    assert.equal((await modifier(null)).statut, 204);
    assert.equal((await trouver(email)).anneeNaissance, null);
    assert.equal((await appel("PUT", `/admin/agenda/clients/${client.id}`, {})).statut, 401);
  });

  await t.test("limite le nombre de commandes par visiteur", async () => {
    const entetes = { "X-Forwarded-For": "10.9.9.9" };
    const codes = [];
    for (let i = 0; i < 11; i++) codes.push((await appel("POST", "/coaching/commandes", {}, entetes)).statut);
    assert.equal(codes.at(-1), 429);
  });
});
