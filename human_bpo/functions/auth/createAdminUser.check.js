const assert = require("node:assert/strict");
const { ALLOWED_ROLES, canCreateAdmin } = require("./createAdminUser");

assert.equal(canCreateAdmin({ role: "developer" }), true);
assert.equal(canCreateAdmin({ roles: ["developer"] }), true);
assert.equal(canCreateAdmin({ role: "super_admin" }), true);
assert.equal(canCreateAdmin({ role: "worker" }), false);
assert.equal(ALLOWED_ROLES.includes("admin"), true);
assert.equal(ALLOWED_ROLES.includes("super_admin"), true);
assert.equal(ALLOWED_ROLES.includes("payment_admin"), true);
assert.equal(ALLOWED_ROLES.includes("developer"), false);

console.log("createAdminUser authorization checks passed");