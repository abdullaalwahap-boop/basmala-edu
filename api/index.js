// Placeholder overridden by `npm run build:vercel` (scripts/build-api.mjs)
export default function handler(_req, res) {
  res.status(503).end("Building");
}
