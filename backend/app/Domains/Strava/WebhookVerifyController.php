<?php

namespace App\Domains\Strava;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** Strava's subscription handshake (GET): only on the secret callback URL and with the right verify token. */
final class WebhookVerifyController
{
    public function __invoke(Request $request, StravaConfig $config, string $token): JsonResponse
    {
        $expected = $config->webhookToken();
        $verify = $request->query('hub_verify_token', $request->query('hub.verify_token'));
        $mode = $request->query('hub_mode', $request->query('hub.mode'));
        if (! hash_equals($expected, $token) || $mode !== 'subscribe' || ! is_string($verify) || ! hash_equals($expected, $verify)) {
            return new JsonResponse(['error' => 'forbidden'], 403);
        }
        $challenge = $request->query('hub_challenge', $request->query('hub.challenge'));

        return new JsonResponse(['hub.challenge' => is_string($challenge) ? $challenge : '']);
    }
}
