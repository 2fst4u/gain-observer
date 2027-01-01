// The WebAssembly module's interface: a NEC-4.2 deck in, its printout out.
//
// Unlike a command-line solver, the module is reusable. momwire keeps no state
// between decks except its caches (ground tables, geometry plans), which make
// later solves of a similar model faster without changing them.
#include <string>

#include "route.h"

namespace {
std::string printout;
std::string failure;
}  // namespace

extern "C" {

// Returns 1 and sets output(), or returns 0 and sets error(). A deck the
// solver rejects (a bad card, an impossible geometry) still returns 1: its
// printout carries the "NEC ERROR" line.
int solve(const char *deck) {
    printout.clear();
    failure.clear();
    std::string reason;
    if (mw::exe::answer(deck, MOMWIRE_VERSION, "wasm", "", printout, reason)) return 1;
    failure = reason.empty() ? "the solver declined this model" : reason;
    return 0;
}

const char *output() { return printout.c_str(); }
const char *error() { return failure.c_str(); }
}
