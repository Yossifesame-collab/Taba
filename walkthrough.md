# Security Summary

Following the audit of `firestore.rules`, client checkout/tracking flows, and collection permissions, four core security controls and a cross-collection hardening pass were implemented without disrupting customer usability or existing store functionality, and without modifying or deploying to the production project (`gen-lang-client-0548729228`):

1. **`phone_order_histories` Access & Privacy Lockdown**:
   - Unauthenticated and unauthorized reads, collection queries (`list`), and writes on `/phone_order_histories/{phone}` are completely blocked.
   - Reads (`get`) are restricted to authenticated active staff with `manageOrders`, `viewReports`, or `manageDelivery`; `create`/`update` require Owner or `manageOrders`; `delete` is restricted to Owner.
   - Same-device "طلباتي السابقة" history is maintained locally via `localStorage` (`taba_my_orders_v1`), while cross-device order lookup requires `orderNumber`, `customerPhone`, and `trackingSecret` to derive the capability key.

2. **Private Capability Tracking & Ownership Proof on `order_tracking`**:
   - Each guest checkout generates a high-entropy 30-character token (150 bits entropy, >= 130-bit minimum floor, strictly via `crypto.getRandomValues`, stored locally on the originating device and displayed once on the confirmation receipt) and NEVER persists the plaintext token in Firestore.
   - Instead, `/order_tracking` documents are keyed strictly under `trackingKey = SHA256("tracking_key_v2:" + orderNumber + ":" + phone + ":" + trackingSecret)` (64-char hex, with transparent `v1` fallback for legacy 10-char test secrets), and `allow list: if false` is enforced. Knowing `orderNumber + customerPhone` without `trackingSecret` cannot read order PII (`allow get` rejects non-hash `orderNumber_phone` IDs for non-staff, and the 64-char SHA-256 capability ID cannot be guessed or listed).
   - Creating a guest `/order_tracking` document enforces `existsAfter`/`getAfter` parity against the parent `/orders` record (`trackingKey`, `actionAuthHash`, `orderId`, `orderNumber`, `customerName`, `zoneName`, `deliveryFee`, `reviewedDiscount`, `status`, `items`, `history`, `createdAt`).

3. **Zero-Plaintext-Secret Hash Chain & Flood Protection on `order_customer_actions`**:
   - Checkout commits only the chain tip `k_10 = SHA256^10(k_0)` (`action_chain_v2` domain separation) as `actionAuthHash`. Each customer `edit`, `cancel`, or `substitute_response` reveals ONLY the next spent preimage `actionProof = k_{10-N}`, verified in Firestore Rules via `hashing.sha256(actionProof).toHexString().lower() == prev.actionAuthHash.lower()`, atomically advancing `order_tracking.actionAuthHash = actionProof`.
   - No plaintext secret ever touches `/order_customer_actions`, spent proofs cannot be replayed (`SHA256(k_9) != k_9`), and knowing `k_9` reveals neither `trackingSecret` nor `k_8..k_0`.
   - `/order_customer_actions` is append-only (`update: if false`, `createdAt == request.time`), readable/deletable only by active `manageOrders` staff, enforces a 15-second cooldown after the initial action, and caps total customer actions per order at `10`.

4. **Per-Item Order Validation & Zero-Trust Browser Pricing on `orders`**:
   - Every element in `orders.items` and `order_tracking.items` (up to 30 items) and `history` (up to 30 entries) is individually schema-validated (`hasAll`, `hasOnly`, `isValidId`, integer `quantity` 1..500, `internalUnitPrice >= 0`).
   - Guest checkout enforces `internalUnitPrice == 0` on every item, forbids `reviewedTotal` and `substitute`, locks `reviewedDiscount == 0`, and verifies `zone.isActive == true && zoneName == zone.name && deliveryFee == zone.fee` against the authoritative `/zones/{zoneId}` document.
   - `updateOrderByStaff` reads `/products/{productId}` inside a Firestore transaction to resolve authoritative catalog `internalPrice` values whenever order prices have not yet been reviewed by staff.

5. **Full Collection Audit Hardening**:
   - Enforced `incoming().id == <docId>` binding across all document collections, locked `/settings/{docId}` strictly to `docId == 'store'` with `hasOnly(...)` field allowlisting, added uppercase code validation on `/coupons/{couponCode}` `get`, prohibited `adminReply` on guest `/complaints` creates, and enforced per-item validation, zero pre-restock (`restocked != true`), and atomic parity on `/return_requests` and `/return_tracking`.

## Verification

- **Rules Linter (`npx eslint firestore.rules`)**: Passed with 0 errors and 0 warnings (`exit code 0`).
- **TypeScript & Build Verification (`tsc --noEmit`, `vite build`, `npm run build:test`)**: Passed with 0 errors; verified `dist-test` targets only `taba-test-6bcd9` with zero references to `gen-lang-client-0548729228`.
- **Cryptographic Hash-Chain & Role Matrix Suite**: Verified all 10 hash-chain preimages (`k_10 -> k_0`), replay rejection, unguessable `trackingKey` capability reads, and allow/deny permissions across all staff/guest/attacker roles.
- **Safety Boundary Check**: Verified `firebase-applet-config.json` remains unchanged and no deployments or live writes were performed against either `gen-lang-client-0548729228` or `taba-test-6bcd9`.
