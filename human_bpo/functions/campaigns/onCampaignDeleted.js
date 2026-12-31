const functions = require("firebase-functions/v1");
const admin = require("firebase-admin");

exports.onCampaignDeleted = functions.firestore
    .document("campaigns/{campaignId}")
    .onDelete(async (snap, context) => {
        const campaignId = context.params.campaignId;
        const db = admin.firestore();

        console.log(`Campaign deleted: ${campaignId}. Deleting associated tasks and leads...`);

        // Release any unspent reserved budget back to the client's wallet so
        // deleting a funded campaign does not permanently lock those funds.
        try {
            const data = snap.data() || {};
            const clientId = data.clientId;
            const reserved = Number(data.reserved || 0);
            const spent = Number(data.spentAmount || 0);
            const remaining = Math.max(0, reserved - spent);
            if (clientId && remaining > 0) {
                const walletRef = db.collection("client_wallets").doc(clientId);
                await db.runTransaction(async (txn) => {
                    const w = await txn.get(walletRef);
                    if (!w.exists) return;
                    const curReserved = Number(w.data().reservedBalance || 0);
                    txn.update(walletRef, {
                        reservedBalance: Math.max(0, curReserved - remaining),
                        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                    });
                });
                console.log(`Released ₹${remaining} reserved budget for deleted campaign ${campaignId}.`);
            }
        } catch (relErr) {
            console.warn(`Failed to release reservation for campaign ${campaignId}:`, relErr.message);
        }

        try {
            // Delete all docs matching a query in bounded pages of 400 to avoid
            // loading huge collections into memory or exceeding the 500/batch cap.
            const deleteQueryInPages = async (query) => {
                let total = 0;
                // eslint-disable-next-line no-constant-condition
                while (true) {
                    const snap = await query.limit(400).get();
                    if (snap.empty) break;
                    const batch = db.batch();
                    snap.docs.forEach((doc) => batch.delete(doc.ref));
                    await batch.commit();
                    total += snap.size;
                    if (snap.size < 400) break;
                }
                return total;
            };

            const tasksDeleted = await deleteQueryInPages(
                db.collection("tasks").where("campaignId", "==", campaignId)
            );
            const leadsDeleted = await deleteQueryInPages(
                db.collection("campaign_leads").where("campaignId", "==", campaignId)
            );
            const assignmentsDeleted = await deleteQueryInPages(
                db.collection("task_assignments").where("campaignId", "==", campaignId)
            );

            console.log(`Successfully deleted ${tasksDeleted + leadsDeleted + assignmentsDeleted} documents associated with campaign ${campaignId}`);
        } catch (err) {
            console.error(`Error deleting tasks/leads for campaign ${campaignId}:`, err);
        }
    });
