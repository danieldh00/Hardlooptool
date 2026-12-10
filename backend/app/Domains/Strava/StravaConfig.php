<?php

namespace App\Domains\Strava;

use App\Domains\Integrations\IntegrationStore;

/**
 * Client id and secret of the user's own Strava API app: from the server environment, else from the settings
 * (encrypted in the integrations table). The secret never goes to the browser.
 */
final class StravaConfig
{
    public function __construct(private readonly IntegrationStore $store) {}

    /**
     * @return array{clientId: string, clientSecret: string, source: string}|null
     */
    public function credentials(): ?array
    {
        $envId = config('services.strava.client_id');
        $envSecret = config('services.strava.client_secret');
        if (is_string($envId) && $envId !== '' && is_string($envSecret) && $envSecret !== '') {
            return ['clientId' => $envId, 'clientSecret' => $envSecret, 'source' => 'env'];
        }
        $stored = $this->store->get('strava-config');
        $id = $stored['clientId'] ?? null;
        $secret = $stored['clientSecret'] ?? null;

        return is_string($id) && $id !== '' && is_string($secret) && $secret !== ''
            ? ['clientId' => $id, 'clientSecret' => $secret, 'source' => 'app']
            : null;
    }

    public function fromEnvironment(): bool
    {
        return ($this->credentials()['source'] ?? null) === 'env';
    }

    public function save(string $clientId, string $clientSecret): void
    {
        $this->store->put('strava-config', ['clientId' => $clientId, 'clientSecret' => $clientSecret]);
    }

    public function remove(): void
    {
        $this->store->forget('strava-config');
    }

    /** Verification token of the webhook callback URL: derived from the application key, never stored. */
    public function webhookToken(): string
    {
        $key = config('app.key');

        return substr(rtrim(strtr(base64_encode(hash_hmac('sha256', 'hardlopen-strava-webhook-v1', is_string($key) ? $key : '', true)), '+/', '-_'), '='), 0, 32);
    }
}
