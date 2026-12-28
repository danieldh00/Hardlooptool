<?php

namespace App\Domains\Strava;

use App\Domains\Integrations\IntegrationHealth;
use App\Domains\Integrations\IntegrationLog;
use Illuminate\Http\JsonResponse;

final class DisconnectController
{
    public function __invoke(StravaClient $client, StravaWebhook $webhook, IntegrationLog $log, IntegrationHealth $health): JsonResponse
    {
        try {
            $client->deauthorize();
        } catch (StravaException $e) {
            $log->write('strava', 'warn', 'Autorisatie intrekken bij Strava mislukt: '.$e->getMessage());
        }
        $client->forgetTokens();
        $health->forget('strava');
        $webhook->disable();
        $log->write('strava', 'info', 'Strava ontkoppeld.');

        return new JsonResponse(['ok' => true]);
    }
}
