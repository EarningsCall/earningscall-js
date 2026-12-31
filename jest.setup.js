// The unit tests expect requests to go to the default address, so ignore an override
// from the developer's shell.
delete process.env.EARNINGSCALL_API_BASE;
