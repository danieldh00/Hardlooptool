<?php

namespace App\Domains\Strava;

use Illuminate\Http\JsonResponse;

final class EnableWebhookController
{
    public function __invoke(StravaWebhook $webhook): JsonResponse
    {
        $webhook->enable(config('app.url') ?? '');

        return new JsonResponse(['ok' => true]);
    }
}
