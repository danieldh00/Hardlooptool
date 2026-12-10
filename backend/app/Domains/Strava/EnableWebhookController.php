<?php

namespace App\Domains\Strava;

use Illuminate\Http\JsonResponse;

final class EnableWebhookController
{
    public function __invoke(StravaWebhook $webhook): JsonResponse
    {
        $base = config('app.url');
        $webhook->enable(is_string($base) ? $base : '');

        return new JsonResponse(['ok' => true]);
    }
}
