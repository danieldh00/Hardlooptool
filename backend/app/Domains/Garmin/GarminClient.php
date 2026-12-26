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
        return $this->fetch($path, [], '*/*')?->body();
    }

    /**
     * A 401 gets one retry with a fresh token.
     *
     * @param  array<string, scalar>  $query
     */
    private function fetch(string $path, array $query, string $accept = 'application/json'): ?Response
    {
        $response = $this->request($path, $query, $this->token(), $accept);
        if ($response->status() === 401) {
            $response = $this->request($path, $query, $this->token(fresh: true), $accept);
        }
        if ($response->status() === 401 || $response->status() === 403) {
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
        $response = $this->send(fn () => Http::timeout(20)->withHeaders(['Authorization' => 'ApiKey '.$apiKey])->acceptJson()->post(self::BASE.self::TOKEN_PATH));
        if ($response->status() === 401 || $response->status() === 403) {
            throw new GarminException('Garmin weigert de sleutel: maak in Garmin Connect een nieuwe aan.', 409, 'key_rejected');
        }
        if (! $response->successful()) {
            throw new GarminException('Garmin gaf geen token ('.$response->status().').', 424, 'garmin_error');
        }
        // The documentation shows no response body; accept the usual OAuth names.
        $access = $response->json('access_token') ?? $response->json('accessToken') ?? $response->json('token');
        if (! is_string($access) || $access === '') {
            throw new GarminException('Garmin gaf een onverwacht antwoord op de tokenaanvraag.', 424, 'garmin_error');
        }
        $lifetime = $response->json('expires_in') ?? $response->json('expiresIn');
        $this->store->put(self::TOKEN_STORE, ['token' => $access, 'expiresAt' => time() + (is_numeric($lifetime) ? min((int) $lifetime, 86_400) : 82_800)]);

        return $access;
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
