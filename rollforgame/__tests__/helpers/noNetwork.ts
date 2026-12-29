// Tests never reach the network: a request nobody mocked fails like a phone
// that is offline (the game page looks up other editions by itself, for one).
globalThis.fetch = (async () => {
  throw new TypeError('Network request failed (not mocked in this test)');
}) as typeof fetch;

export {};
