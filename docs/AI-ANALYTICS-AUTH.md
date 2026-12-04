# AI Analytics tool authentication

The Python AI service calls back into RiverGrandAPI to run AI Analytics tools
(`GET /ai-analytics/tools`, `POST /ai-analytics/tools/invoke`). These calls
are no longer scoped by a trusted `X-Org-Id` header. Each one must carry a
short-lived signed **principal token** that RiverGrandAPI minted for the
current user's turn.

## Flow

1. An authenticated admin calls `POST /ai-analytics/chat`. The route guards
   (`JwtAuthGuard`, `RolesGuard`, `PermissionsGuard` with
   `AI_ANALYTICS:canView`) authorize the user.
2. RiverGrandAPI mints a principal token for that user, org, role and
   conversation. It sends the token to the Python service in two places:
   - the `X-AI-Server-Principal` request header
   - the `principal_token` field of the JSON body
3. The Python service treats the token as **opaque**. It must not decode,
   verify or change it. On every tool call during that turn it sends:
   - `X-API-Key: <SHIFT_SUMMARY_API_KEY>`, the shared service key (kept as
     defence in depth)
   - `X-AI-Server-Principal: <token>`
4. `AiAnalyticsToolsGuard` checks the API key, then verifies the token's
   signature, `alg`, `iss`, `aud` and `exp`. It scopes the request **only**
   to the token's org. The controller then requires the
   `analytics.tools.invoke` capability.

## Token format

The token is an HS256 JWT signed with `AI_SERVER_PRINCIPAL_SIGNING_KEY`. That
key is separate from `JWT_SECRET` and the two are never shared.

| Claim  | Meaning                                         |
|--------|-------------------------------------------------|
| `sub`  | User id                                         |
| `org`  | Organization id (the only source of tool scope) |
| `role` | Upper-cased role slug                           |
| `sid`  | Conversation id                                 |
| `caps` | Capabilities, e.g. `["analytics.tools.invoke"]` |
| `iss`  | `rivergrand-api`                                |
| `aud`  | `admin`                                         |
| `iat` / `exp` | Issued at / expiry (TTL `AI_SERVER_PRINCIPAL_TTL_SECONDS`, default 120 s) |
| `jti`  | Random token id                                 |

No token is minted for DSP, care coordinator, family or responsible-party
roles.

## Error contract

| Situation | Status |
|-----------|--------|
| Valid API key, missing / forged / expired / wrong-audience token | `401` |
| Valid token without `analytics.tools.invoke` | `403` |
| `X-Org-Id` header present but different from the token's org | `403` |
| Signing key unset on the API | `401` (fails closed) |

`X-Org-Id` is never used for scope. Sending it is optional. If it is sent, it
must match the token's org.

## Sanitized responses

- A tool that fails returns
  `{ tool, error: "We couldn't load this data right now. Please try again.", correlation_id, data_available: false }`.
  The full error is logged on the server under that `correlation_id`.
- When the Python service can't be reached, `POST /ai-analytics/chat` returns
  a data-only fallback with `is_fallback: true`, `data_available: false` and
  a `correlation_id`. If the fallback cannot be built either, the response is
  the generic message "We couldn't load this report right now. Please try
  again."
- Whenever `data_available` is `false`, risk alerts are suppressed:
  `risk_level` is `Low`, `risk_reason` is empty and `risks` is an empty list.
  The UI should not show an operational-risk banner on fallback or zero data.

## Operations

`AI_SERVER_PRINCIPAL_SIGNING_KEY` must be a random value of at least 32
bytes, stored in AWS Secrets Manager next to the other API secrets and
injected into the ECS task definition. To rotate it, update the secret and
redeploy. Tokens in flight stop working within one TTL.
