<?php

namespace App\Domains\Garmin;

use App\Domains\Integrations\IntegrationStore;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;

/**
 * Talks to the Garmin Connect Personal API (read only). The personal API key is exchanged for an access
 * token that lasts 24 hours (no refresh tokens); the token is kept encrypted next to the key.
 */
final class GarminClient
{
    private const BASE = 'https://personal.connectapi.garmin.com';

    private const TOKEN_PATH = '/personalapitoken-service/personal-api/personal-api-key/token';

    private const TOKEN_STORE = 'garmin-token';

    public function __construct(
        private readonly GarminKey $key,
        private readonly IntegrationStore $store,
    ) {}

    /**
     * GET on the Garmin API; null when there is nothing.
     *
     * @param  array<string, scalar>  $query
     */
    public function get(string $path, array $query = []): mixed
    {
        return $this->fetch($path, $query)?->json();
    }

    /** The bytes of a file; null when Garmin has none. */
    public function download(string $path): ?string
    {
        return $this->fetch($path, [], '*/*', isFile: true)?->body();
    }

    /**
     * A 401 gets one retry with a fresh token. A 403 on one file says nothing about the key.
     *
     * @param  array<string, scalar>  $query
     */
    private function fetch(string $path, array $query, string $accept = 'application/json', bool $isFile = false): ?Response
    {
        $response = $this->request($path, $query, $this->token(), $accept);
        if ($response->status() === 401) {
            $response = $this->request($path, $query, $this->token(fresh: true), $accept);
        }
        if ($response->status() === 401 || ($response->status() === 403 && ! $isFile)) {
            throw new GarminException('Garmin weigert de sleutel: maak in Garmin Connect een nieuwe aan.', 409, 'key_rejected');
        }
        if ($response->status() === 429) {
            throw new GarminException('Garmin-limiet bereikt, probeer het later opnieuw.', 429, 'rate_limited');
        }
        if ($response->status() === 204 || $response->status() === 404) {
            return null;
        }
        if (! $response->successful()) {
            throw new GarminException('Garmin gaf een fout ('.$response->status().').', 424, 'garmin_error');
        }

        return $response;
    }

    /**
     * @param  array<string, scalar>  $query
     */
    private function request(string $path, array $query, string $token, string $accept): Response
    {
        return $this->send(fn () => Http::timeout(20)->withToken($token)->accept($accept)->get(self::BASE.$path, $query));
    }

    private function token(bool $fresh = false): string
    {
        $apiKey = $this->key->get();
        if ($apiKey === null) {
            throw new GarminException('Garmin is niet gekoppeld: vul eerst de sleutel in.', 409, 'not_connected');
        }
        $cached = $this->store->get(self::TOKEN_STORE);
        $token = $cached['token'] ?? null;
        $expiresAt = $cached['expiresAt'] ?? 0;
        if (! $fresh && is_string($token) && is_numeric($expiresAt) && (int) $expiresAt - 300 > time()) {
            return $token;
        }
        $new = $this->requestToken($apiKey);
        $this->store->put(self::TOKEN_STORE, $new);

        return $new['token'];
    }

    /**
     * Tries a key before it is saved. Only a refusal by Garmin throws: when Garmin is away, the key can still be right.
     *
     * @throws GarminException
     */
    public function tryKey(string $apiKey): void
    {
        try {
            $this->requestToken($apiKey);
        } catch (GarminException $e) {
            if ($e->errorCode === 'key_rejected') {
                throw $e;
            }
        }
    }

    /**
     * @return array{token: string, expiresAt: int}
     */
    private function requestToken(string $apiKey): array
    {
        // Garmin answers with the bare token as text/plain and refuses a request that only accepts JSON (406).
        $response = $this->send(fn () => Http::timeout(20)->withHeaders(['Authorization' => 'ApiKey '.$apiKey])->accept('*/*')->send('POST', self::BASE.self::TOKEN_PATH));
        if ($response->status() === 401 || $response->status() === 403) {
            throw new GarminException('Garmin weigert de sleutel: maak in Garmin Connect een nieuwe aan.', 409, 'key_rejected');
        }
        if (! $response->successful()) {
            throw new GarminException('Garmin gaf geen token ('.$response->status().').', 424, 'garmin_error');
        }
        $access = trim($response->body());
        $expiresAt = self::expiry($access);
        if ($expiresAt === null) {
            throw new GarminException('Garmin gaf een onverwacht antwoord op de tokenaanvraag.', 424, 'garmin_error');
        }

        return ['token' => $access, 'expiresAt' => $expiresAt];
    }

    /** The end time (epoch seconds) inside a JWT; null when the text is not a JWT with an end time. */
    private static function expiry(string $token): ?int
    {
        if (preg_match('/^[\w-]+\.([\w-]+)\.[\w-]+$/D', $token, $parts) !== 1) {
            return null;
        }
        $claims = json_decode((string) base64_decode(strtr($parts[1], '-_', '+/'), true), true);
        $end = is_array($claims) ? ($claims['exp'] ?? null) : null;

        return is_numeric($end) ? (int) $end : null;
    }

    /**
     * @param  callable(): Response  $call
     */
    private function send(callable $call): Response
    {
        try {
            return $call();
        } catch (ConnectionException) {
            throw new GarminException('Garmin is niet bereikbaar.', 424, 'unreachable');
        }
    }
}
