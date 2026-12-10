<?php

namespace App\Domains\Admin;

use App\Domains\Audit\AuditLog;
use App\Support\Sync\InvalidRecord;
use Closure;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

/**
 * Guards /api/admin/v1: Bearer token only (no cookie or session counts), a 404 when no token exists, a rate limit per
 * scope and an audit entry for every write. The routes are public on purpose (no auth:sanctum): the token is the credential.
 */
final class AdminAuthenticate
{
    public const PRINCIPAL = 'admin.principal';

    /** Set by the create action: the id of the new record, for the audit entry. */
    public const CREATED_ID = 'admin.created_id';

    private const REQUEST_ID_PATTERN = '/^[A-Za-z0-9._:-]{1,128}$/';

    private const WRITE_METHODS = ['POST', 'PUT', 'PATCH', 'DELETE'];

    public function __construct(
        private readonly AdminTokens $tokens,
        private readonly AuditLog $audit,
    ) {}

    public function handle(Request $request, Closure $next): Response
    {
        // No valid token configured at all: the API does not exist.
        if (! $this->tokens->enabled()) {
            return $this->finish(new JsonResponse(['error' => 'not_found'], 404), $this->requestId($request));
        }
        $requestId = $this->requestId($request);

        $principal = $this->tokens->authenticate($request->headers->get('Authorization'));
        if ($principal === null) {
            // All failed attempts share one bucket: behind the tunnel every request comes from one address.
            $error = $this->limited('unauthorized', $this->limit('fail'))
                ?? new JsonResponse(['error' => 'unauthorized'], 401);

            return $this->finish($error, $requestId);
        }
        $request->attributes->set(self::PRINCIPAL, $principal);

        $isList = $request->isMethod('GET') && preg_match('#^api/admin/v1/(?!meta/?$|openapi\.json/?$|summary/?$)[^/]+/?$#', $request->path()) === 1;
        $this->tokens->touch($principal, $isList);

        $isWrite = in_array($request->method(), self::WRITE_METHODS, true);
        if ($isWrite && ! $principal->canWrite()) {
            $response = new JsonResponse(['error' => 'forbidden'], 403);
        } else {
            $response = $this->limited(($isWrite ? 'write:' : 'read:').$principal->scope, $this->limit($isWrite ? 'write' : 'read'))
                ?? $this->run($request, $next);
        }

        if ($isWrite && $response->getStatusCode() !== 429) {
            $this->auditWrite($request, $principal, $requestId, $response->getStatusCode());
        }

        return $this->finish($response, $requestId);
    }

    /**
     * Runs the route; errors of the admin API and invalid records become their JSON response here, so the audit entry still gets written.
     */
    private function run(Request $request, Closure $next): Response
    {
        try {
            /** @var Response $response */
            $response = $next($request);

            return $response;
        } catch (AdminError|InvalidRecord $error) {
            return $error->render();
        }
    }

    private function limit(string $kind): int
    {
        $value = config("admin.limits.{$kind}");

        return is_int($value) ? $value : 30;
    }

    /**
     * A 429 response when the bucket is full, otherwise null (and the hit is counted).
     */
    private function limited(string $key, int $max): ?JsonResponse
    {
        $key = "admin-api:{$key}";
        if (RateLimiter::tooManyAttempts($key, $max)) {
            return new JsonResponse(
                ['error' => 'rate_limited', 'message' => 'Te veel verzoeken, probeer het zo opnieuw.'],
                429,
                ['Retry-After' => (string) RateLimiter::availableIn($key)],
            );
        }
        RateLimiter::hit($key, 60);

        return null;
    }

    private function requestId(Request $request): string
    {
        $given = $request->headers->get('X-Request-Id');

        return $given !== null && preg_match(self::REQUEST_ID_PATTERN, $given) === 1 ? $given : (string) Str::uuid();
    }

    /**
     * Audit entry without content and without the token: who, what, and the result.
     */
    private function auditWrite(Request $request, AdminPrincipal $principal, string $requestId, int $status): void
    {
        $segments = array_values(array_filter(explode('/', $request->path()), static fn (string $part): bool => $part !== ''));
        $collection = $segments[3] ?? null;
        $created = $request->attributes->get(self::CREATED_ID);
        $id = is_string($created) ? $created : ($segments[4] ?? null);
        $this->audit->record('admin_api.write', null, [
            'request_id' => $requestId,
            'token' => $principal->name,
            'scope' => $principal->scope,
            'method' => $request->method(),
            'collection' => $collection !== null && preg_match('/^[A-Za-z0-9_-]{1,64}$/', $collection) === 1 ? $collection : null,
            'id' => $id !== null && preg_match('/^[A-Za-z0-9_-]{1,64}$/', $id) === 1 ? $id : null,
            'status' => $status,
        ]);
    }

    private function finish(Response $response, string $requestId): Response
    {
        $response->headers->set('X-Request-Id', $requestId);
        $response->headers->set('Cache-Control', 'no-store');

        return $response;
    }
}
