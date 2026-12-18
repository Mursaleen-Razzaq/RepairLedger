# RepairLedger Tracking API

The Express service is the public gateway for repair tracking. It forwards lookups to the private NestJS API; database access remains in NestJS.

## Configuration

- `PORT` sets the Express listening port (defaults to `3001`).
- `NEST_API_URL` is the base URL of the private NestJS service.
- `TRACKING_SERVICE_TOKEN` is the shared 32-byte base64url service credential.
- `FRONTEND_ORIGINS` is a comma-separated allowlist of browser origins. An unset or empty value allows no cross-origin browser origins.

Example local configuration:

```env
PORT=3001
NEST_API_URL=http://localhost:3000
TRACKING_SERVICE_TOKEN=<32-byte-base64url-credential>
FRONTEND_ORIGINS=http://localhost:5173
```

The public `POST /tracking/lookup` endpoint has a fixed-window limit of 30 requests per client IP per 15 minutes. Its request timeout to NestJS is 5 seconds.

Run `npm test` for gateway tests with a mocked upstream, `npm run build` to type-check and compile, and `npm start` to run the compiled service.
