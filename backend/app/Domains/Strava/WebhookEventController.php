<?php

namespace App\Domains\Strava;

use App\Domains\Integrations\IntegrationLog;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** Strava's messages (POST): always 200 once the URL token is right, otherwise Strava keeps retrying. */
final class WebhookEventController
{
    public function __invoke(Request $request, StravaConfig $config, StravaWebhook $webhook, IntegrationLog $log, string $token): JsonResponse
    {
        if (! hash_equals($config->webhookToken(), $token)) {
            return new JsonResponse(['error' => 'not_found'], 404);
        }
        try {
            $webhook->handle($request->json()->all());
        } catch (StravaException $e) {
            $log->write('strava', 'warn', 'Webhookmelding niet verwerkt: '.$e->getMessage());
        }

        return new JsonResponse(['ok' => true]);
    }
}
