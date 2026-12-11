// Netlify builds the TypeScript server into server/dist before starting this
// long-lived Node server. Socket.IO keeps its live room connections here.
import "../../server/dist/server/src/index.js";
