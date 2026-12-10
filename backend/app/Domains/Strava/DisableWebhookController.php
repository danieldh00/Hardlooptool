<?php

namespace App\Domains\Strava;

use Illuminate\Http\JsonResponse;

final class DisableWebhookController
{
    public function __invoke(StravaWebhook $webhook): JsonResponse
    {
        $webhook->disable();

        return new JsonResponse(['ok' => true]);
    }
}
