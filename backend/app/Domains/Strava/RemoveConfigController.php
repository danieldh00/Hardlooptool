<?php

namespace App\Domains\Strava;

use Illuminate\Http\JsonResponse;

final class RemoveConfigController
{
    public function __invoke(StravaConfig $config, StravaClient $client): JsonResponse
    {
        if ($config->fromEnvironment()) {
            throw new StravaException('Strava staat in de serverconfiguratie; haal het daar weg.', 409, 'env_config');
        }
        if ($client->tokens() !== null) {
            throw new StravaException('Ontkoppel Strava eerst.', 409, 'connected');
        }
        $config->remove();

        return new JsonResponse(['ok' => true]);
    }
}
