// Daily message counts for the floating chatbot (APIs/dsservice.js), so a
// guest gets a few free messages before being asked to log in and a
// logged-in user has a ceiling too. Every message is a paid LLM call.
//
// Kept in memory: counts reset when the server restarts, and two server
// instances would count separately. Fine for a single small instance; move
// to Redis (see CLAUDE.md, caching-layer backlog item) before scaling out.
// Days roll over at midnight UTC.

const counts = new Map();
let countsDay = null;

function today() {
    return new Date().toISOString().slice(0, 10);
}

function resetIfNewDay() {
    const day = today();
    if (day !== countsDay) {
        counts.clear();
        countsDay = day;
    }
}

// Takes one message from `key`'s allowance for today. Returns whether it was
// allowed and how many are left after it.
function tryConsume(key, limit) {
    resetIfNewDay();
    const used = counts.get(key) || 0;
    if (used >= limit) return { allowed: false, remaining: 0 };
    counts.set(key, used + 1);
    return { allowed: true, remaining: limit - used - 1 };
}

// Gives a message back, for a call that failed before the LLM answered.
function refund(key) {
    const used = counts.get(key) || 0;
    if (used > 0) counts.set(key, used - 1);
}

function resetAll() {
    counts.clear();
}

module.exports = { tryConsume, refund, resetAll };
