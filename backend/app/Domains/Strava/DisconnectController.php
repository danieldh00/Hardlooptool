<?php

namespace App\Domains\Strava;

use App\Domains\Integrations\IntegrationLog;
use Illuminate\Http\JsonResponse;

final class DisconnectController
{
    public function __invoke(StravaClient $client, StravaWebhook $webhook, IntegrationLog $log): JsonResponse
    {
        try {
            $client->deauthorize();
        } catch (StravaException $e) {
            $log->write('strava', 'warn', 'Autorisatie intrekken bij Strava mislukt: '.$e->getMessage());
        }
        $client->forgetTokens();
        $webhook->disable();
        $log->write('strava', 'info', 'Strava ontkoppeld.');

        return new JsonResponse(['ok' => true]);
    }
}
