// Chargé avant le serveur pendant les tests (node -r) : remplace Stripe, Resend et Cloudflare par des faux.
// La vérification de signature des webhooks reste celle du vrai SDK.
const fs = require("fs");
const path = require("path");
const Stripe = require("stripe");
const stripeLib = require("../../src/lib/stripe");

const dossier = process.env.FAUX_SERVICES_DIR;
const journal = (nom, ligne) => fs.appendFileSync(path.join(dossier, nom), JSON.stringify(ligne) + "\n");
const existe = (nom) => fs.existsSync(path.join(dossier, nom));
const sessions = new Map();

const faux = {
  webhooks: new Stripe("sk_test_faux").webhooks,
  checkout: {
    sessions: {
      create: async (params) => {
        if (existe("stripe-en-panne")) throw new Error("Stripe en panne (test)");
        const id = `cs_test_${sessions.size + 1}`;
        const session = { id, status: "open", url: `http://localhost:4200/faux-stripe/${id}` };
        sessions.set(id, session);
        journal("sessions.jsonl", { id, params });
        return session;
      },
      retrieve: async (id) => sessions.get(id),
      expire: async (id) => Object.assign(sessions.get(id), { status: "expired" }),
    },
  },
  refunds: { create: async (params, options) => journal("remboursements.jsonl", { params, options }) },
};
stripeLib.obtenirStripe = () => faux;

const vraiFetch = globalThis.fetch;
globalThis.fetch = async (url, options) => {
  if (String(url).startsWith("https://api.cloudflare.com/")) {
    const result = String(url).endsWith("/direct_upload")
      ? { uploadURL: "https://upload.example.com/video", uid: "uid_test" }
      : { status: { state: "ready" } };
    return new Response(JSON.stringify({ success: true, result }), { status: 200 });
  }
  if (!String(url).startsWith("https://api.resend.com/")) return vraiFetch(url, options);
  if (existe("resend-en-panne")) return new Response("panne", { status: 500 });
  journal("emails.jsonl", JSON.parse(options.body));
  return new Response("{}", { status: 200 });
};
