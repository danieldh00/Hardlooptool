<?php

namespace App\Domains\Strava;

use App\Domains\Integrations\IntegrationStore;
use Illuminate\Contracts\Cache\LockTimeoutException;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;

/**
 * Talks to the Strava API (OAuth 2, read only). Tokens live encrypted in the integrations table (key `strava`).
 */
final class StravaClient
{
    private const AUTHORIZE_URL = 'https://www.strava.com/oauth/authorize';

    private const TOKEN_URL = 'https://www.strava.com/oauth/token';

    private const DEAUTH_URL = 'https://www.strava.com/oauth/deauthorize';

    private const API = 'https://www.strava.com/api/v3';

    public const SCOPE = 'read,activity:read_all,profile:read_all';

    /** Share of Strava's read limit the background import may use; the rest stays free for new runs and opened runs. */
    private const BACKGROUND_SHARE = 0.8;

    private bool $quotaLow = false;

    public function __construct(
        private readonly IntegrationStore $store,
        private readonly StravaConfig $config,
    ) {}

    public function authorizeUrl(string $redirectUri, string $state): string
    {
        $credentials = $this->requireCredentials();

        return self::AUTHORIZE_URL.'?'.http_build_query([
            'client_id' => $credentials['clientId'],
            'response_type' => 'code',
            'redirect_uri' => $redirectUri,
            'approval_prompt' => 'auto',
            'scope' => self::SCOPE,
            'state' => $state,
        ]);
    }

    /**
     * @return array<mixed, mixed>|null
     */
    public function tokens(): ?array
    {
        $tokens = $this->store->get('strava');

        return is_array($tokens) && isset($tokens['refreshToken']) ? $tokens : null;
    }

    /**
     * @param  array<mixed, mixed>  $tokens
     */
    public function saveTokens(array $tokens): void
    {
        $this->store->put('strava', $tokens);
    }

    public function forgetTokens(): void
    {
        $this->store->forget('strava');
    }

    /**
     * @return array<mixed, mixed>
     */
    public function exchangeCode(string $code): array
    {
        $t = $this->tokenRequest(['code' => $code, 'grant_type' => 'authorization_code']);
        $athlete = $t['athlete'] ?? null;
        $tokens = [
            'accessToken' => $t['access_token'] ?? null,
            'refreshToken' => $t['refresh_token'] ?? null,
            'expiresAt' => $this->ms($t['expires_at'] ?? 0),
            'athlete' => is_array($athlete) ? ['id' => $athlete['id'] ?? null, 'name' => trim((is_string($athlete['firstname'] ?? null) ? $athlete['firstname'] : '').' '.(is_string($athlete['lastname'] ?? null) ? $athlete['lastname'] : ''))] : null,
            'lastSync' => 0,
            'shoes' => [],
        ];
        $this->saveTokens($tokens);

        return $tokens;
    }

    /**
     * A valid access token, refreshed when needed (Strava tokens last 6 hours).
     *
     * @return array<mixed, mixed>
     */
    public function freshTokens(): array
    {
        $tokens = $this->tokens();
        if ($tokens !== null && self::isFresh($tokens)) {
            return $tokens;
        }

        // Strava replaces the refresh token, so two refreshes at the same time would lose the connection.
        return $this->withTokenLock(function (): array {
            $tokens = $this->tokens();
            if ($tokens === null) {
                throw new StravaException('Strava is niet gekoppeld', 409, 'not_connected');
            }
            if (self::isFresh($tokens)) {
                return $tokens;
            }
            $t = $this->tokenRequest(['grant_type' => 'refresh_token', 'refresh_token' => $tokens['refreshToken']]);
            $next = [...$tokens, 'accessToken' => $t['access_token'] ?? null, 'refreshToken' => $t['refresh_token'] ?? $tokens['refreshToken'], 'expiresAt' => $this->ms($t['expires_at'] ?? 0)];
            $this->saveTokens($next);

            return $next;
        });
    }

    /**
     * Stores extra fields next to the tokens, without undoing a refresh or a disconnect that happened meanwhile.
     *
     * @param  array<string, mixed>  $fields
     */
    public function mergeTokens(array $fields): void
    {
        $this->withTokenLock(function () use ($fields): void {
            $current = $this->tokens();
            if ($current !== null) {
                $this->saveTokens([...$current, ...$fields]);
            }
        });
    }

    /**
     * @param  array<mixed, mixed>  $tokens
     */
    private static function isFresh(array $tokens): bool
    {
        $expiresAt = $tokens['expiresAt'] ?? 0;

        return is_numeric($expiresAt) && (int) $expiresAt - 60_000 > (int) (microtime(true) * 1000);
    }

    /**
     * @template T
     *
     * @param  callable(): T  $work
     * @return T
     */
    private function withTokenLock(callable $work): mixed
    {
        $lock = Cache::lock('strava-tokens', 30);
        try {
            $lock->block(20);
        } catch (LockTimeoutException) {
            throw new StravaException('Er loopt al een Strava-actie', 409, 'busy');
        }
        try {
            return $work();
        } finally {
            $lock->release();
        }
    }

    /**
     * GET on the Strava API. With $allow404 a missing resource gives null.
     *
     * @param  array<mixed, mixed>  $tokens
     * @param  array<string, scalar>  $query
     */
    public function get(array $tokens, string $path, array $query = [], bool $allow404 = false): mixed
    {
        $token = $tokens['accessToken'] ?? null;
        $response = $this->send(fn () => Http::timeout(15)->withToken(is_string($token) ? $token : '')->get(self::API.$path, $query));
        $this->quotaLow = self::nearLimit($response->header('X-ReadRateLimit-Usage'), $response->header('X-ReadRateLimit-Limit'));
        if ($allow404 && $response->status() === 404) {
            return null;
        }
        if ($response->status() === 401) {
            throw new StravaException('Strava-koppeling verlopen: koppel opnieuw', 409, 'not_connected');
        }
        if ($response->status() === 429) {
            $day = self::usedShare($response->header('X-ReadRateLimit-Usage'), $response->header('X-ReadRateLimit-Limit'))[1] ?? 0.0;
            throw new StravaException($day >= 1 ? 'De daglimiet van Strava is bereikt. Vanaf 1 of 2 uur vannacht gaat het ophalen vanzelf verder.' : 'Strava-limiet bereikt, probeer het over een kwartier opnieuw', 429, 'rate_limited');
        }
        if (! $response->successful()) {
            throw new StravaException('Strava gaf een fout ('.$response->status().')', 424, 'strava_error');
        }

        return $response->json();
    }

    /**
     * @return array{id: int}
     */
    public function createSubscription(string $callback, string $verifyToken): array
    {
        $credentials = $this->requireCredentials();
        $response = $this->send(fn () => Http::asForm()->timeout(15)->post(self::API.'/push_subscriptions', [
            'client_id' => $credentials['clientId'],
            'client_secret' => $credentials['clientSecret'],
            'callback_url' => $callback,
            'verify_token' => $verifyToken,
        ]));
        $id = $response->json('id');
        if (! $response->successful() || ! is_numeric($id)) {
            throw new StravaException('Strava weigerde automatisch bijwerken ('.$response->status().self::reason($response).').', 424, 'strava_error');
        }

        return ['id' => (int) $id];
    }

    /** Strava's own explanation, such as "callback url: not verifiable"; never contains credentials. */
    private static function reason(Response $response): string
    {
        $error = $response->json('errors.0');
        $parts = is_array($error) ? array_filter([$error['field'] ?? null, $error['code'] ?? null], is_string(...)) : [];

        return $parts === [] ? '' : ', '.mb_substr(implode(': ', $parts), 0, 120);
    }

    /**
     * The webhook subscription Strava has for this API app; there is at most one per app.
     *
     * @return array{id: int, callback: string}|null
     */
    public function currentSubscription(): ?array
    {
        $credentials = $this->requireCredentials();
        $response = $this->send(fn () => Http::timeout(15)->get(self::API.'/push_subscriptions', [
            'client_id' => $credentials['clientId'],
            'client_secret' => $credentials['clientSecret'],
        ]));
        if (! $response->successful()) {
            throw new StravaException('Strava weigerde automatisch bijwerken ('.$response->status().self::reason($response).').', 424, 'strava_error');
        }
        $id = $response->json('0.id');
        $callback = $response->json('0.callback_url');

        return is_numeric($id) ? ['id' => (int) $id, 'callback' => is_string($callback) ? $callback : ''] : null;
    }

    public function deleteSubscription(int|string $id): void
    {
        $credentials = $this->config->credentials();
        if ($credentials === null) {
            return;
        }
        $this->send(fn () => Http::timeout(15)->withQueryParameters([
            'client_id' => $credentials['clientId'],
            'client_secret' => $credentials['clientSecret'],
        ])->delete(self::API.'/push_subscriptions/'.rawurlencode((string) $id)));
    }

    /** Revokes the authorisation at Strava; errors are the caller's to log, the local connection goes either way. */
    public function deauthorize(): void
    {
        $tokens = $this->freshTokens();
        $token = $tokens['accessToken'] ?? null;
        $this->send(fn () => Http::timeout(15)->withToken(is_string($token) ? $token : '')->post(self::DEAUTH_URL));
    }

    /**
     * @param  array<string, mixed>  $params
     * @return array<mixed, mixed>
     */
    private function tokenRequest(array $params): array
    {
        $credentials = $this->requireCredentials();
        $response = $this->send(fn () => Http::asForm()->timeout(15)->post(self::TOKEN_URL, [
            'client_id' => $credentials['clientId'],
            'client_secret' => $credentials['clientSecret'],
            ...$params,
        ]));
        // Access revoked on strava.com. A refusal of the client id or secret names the resource "Application".
        if (($params['grant_type'] ?? null) === 'refresh_token' && in_array($response->status(), [400, 401], true) && $response->json('errors.0.resource') === 'RefreshToken') {
            throw new StravaException('Strava-koppeling verlopen: koppel opnieuw', 409, 'not_connected');
        }
        if (! $response->successful()) {
            throw new StravaException('Strava weigerde de aanvraag ('.$response->status().')', 424, 'strava_error');
        }
        $body = $response->json();

        return is_array($body) ? $body : [];
    }

    /**
     * @return array{clientId: string, clientSecret: string, source: string}
     */
    private function requireCredentials(): array
    {
        return $this->config->credentials()
            ?? throw new StravaException('Strava is nog niet ingesteld: vul client-id en -secret in bij Instellingen → Strava.', 409, 'not_configured');
    }

    /**
     * @param  callable(): Response  $call
     */
    private function send(callable $call): Response
    {
        try {
            return $call();
        } catch (ConnectionException) {
            throw new StravaException('Strava is niet bereikbaar', 424, 'strava_error');
        }
    }

    /** True when the last response said that most of the 15-minute or daily read limit is used. */
    public function quotaLow(): bool
    {
        return $this->quotaLow;
    }

    /** Both headers hold "15 minutes,day", for example "90,400" and "100,1000". */
    private static function nearLimit(string $usage, string $limit): bool
    {
        return max([0.0, ...self::usedShare($usage, $limit)]) >= self::BACKGROUND_SHARE;
    }

    /**
     * Used part (0-1) of the 15-minute and the daily limit.
     *
     * @return list<float>
     */
    private static function usedShare(string $usage, string $limit): array
    {
        $used = explode(',', $usage);
        $out = [];
        foreach (explode(',', $limit) as $index => $max) {
            $out[] = (int) $max > 0 ? (int) ($used[$index] ?? 0) / (int) $max : 0.0;
        }

        return $out;
    }

    private function ms(mixed $seconds): int
    {
        return is_numeric($seconds) ? (int) $seconds * 1000 : 0;
    }
}
