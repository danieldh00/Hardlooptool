<?php

namespace App\Domains\Strava;

use Illuminate\Http\JsonResponse;

/**
 * Stores client id and secret from the settings. A different API app only after disconnecting: the tokens
 * belong to the app they were issued for.
 */
final class SaveConfigController
{
    public function __invoke(ConfigRequest $request, StravaConfig $config, StravaClient $client): JsonResponse
    {
        if ($config->fromEnvironment()) {
            throw new StravaException('Strava staat in de serverconfiguratie en kan hier niet gewijzigd worden.', 409, 'env_config');
        }
        $clientId = $request->string('clientId')->toString();
        $secret = $request->string('clientSecret')->toString();
        $current = $config->credentials();
        if ($secret === '') {
            if ($current === null || $current['clientId'] !== $clientId) {
                throw new StravaException('Vul het client-secret in.', 422, 'invalid_request');
            }
            $secret = $current['clientSecret'];
        }
        if ($client->tokens() !== null && $current !== null && $current['clientId'] !== $clientId) {
            throw new StravaException('Ontkoppel Strava eerst; daarna kun je een andere API-app instellen.', 409, 'connected');
        }
        $config->save($clientId, $secret);

        return new JsonResponse(['clientId' => $clientId]);
    }
}
