<?php

namespace App\Domains\Strava;

use App\Domains\Activities\ActivityWriter;
use App\Domains\Integrations\IntegrationHealth;
use App\Domains\Integrations\IntegrationStore;

/** The connection state the settings screen shows. Never includes tokens or the client secret. */
final class StravaStatus
{
    public function __construct(
        private readonly StravaClient $client,
        private readonly StravaConfig $config,
        private readonly IntegrationStore $store,
        private readonly StravaSync $sync,
        private readonly ActivityWriter $activities,
        private readonly IntegrationHealth $health,
    ) {}

    /**
     * @return array{configured: bool, source: string|null, clientId: string|null, connected: bool, athlete: string|null, lastSync: int|null, lastError: array{at: int, message: string}|null, shoes: list<mixed>, webhook: bool, historyDone: bool, withoutDetail: int}
     */
    public function get(): array
    {
        $tokens = $this->client->tokens();
        $credentials = $this->config->credentials();
        $athlete = $tokens['athlete'] ?? null;
        $name = is_array($athlete) ? ($athlete['name'] ?? null) : null;
        $lastSync = $tokens['lastSync'] ?? null;
        $shoes = $tokens['shoes'] ?? [];

        return [
            'configured' => $credentials !== null,
            'source' => $credentials['source'] ?? null,
            'clientId' => $credentials['clientId'] ?? null,
            'connected' => $tokens !== null,
            'athlete' => is_string($name) && $name !== '' ? $name : null,
            'lastSync' => is_numeric($lastSync) && (int) $lastSync > 0 ? (int) $lastSync : null,
            'lastError' => $this->health->get('strava')['lastError'],
            'shoes' => is_array($shoes) ? array_values($shoes) : [],
            'webhook' => $this->store->get('strava-webhook') !== null,
            'historyDone' => $this->sync->historyDone(),
            'withoutDetail' => $this->activities->countWithoutDetail(),
        ];
    }
}
