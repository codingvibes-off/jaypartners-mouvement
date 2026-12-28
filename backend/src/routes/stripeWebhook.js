const prisma = require("../lib/prisma");
const { obtenirStripe, sessionPayeeEnTotalite } = require("../lib/stripe");
const { traiterEvenement } = require("../lib/commandes");

// Nécessite le corps BRUT de la requête (non parsé en JSON) pour vérifier la signature
// Stripe — monté séparément dans server.js, avant express.json().
async function webhookAchats(req, res) {
  const signature = req.headers["stripe-signature"];
  const secret = process.env.STRIPE_WEBHOOK_SECRET;

  let event;
  try {
    const stripe = obtenirStripe();
    event = stripe.webhooks.constructEvent(req.body, signature, secret);
  } catch (err) {
    return res.status(400).send("Webhook invalide");
  }

  if (event.type === "checkout.session.completed") {
    const session = event.data.object;
    const achat = session.id
      ? await prisma.achat.findUnique({ where: { stripeSessionId: session.id } })
      : null;
    if (achat && sessionPayeeEnTotalite(session, achat)) {
      await prisma.achat.update({
        where: { id: achat.id },
        data: { statut: "PAYE", email: session.customer_details?.email || undefined },
      });
    }
  }

  // Commandes de coaching. Une erreur ici renvoie un 500 : Stripe renverra l'événement.
  await traiterEvenement(event);

  res.json({ received: true });
}

module.exports = { webhookAchats };
