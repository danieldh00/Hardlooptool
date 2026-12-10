<?php

namespace App\Domains\Integrations;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** The log of one connection for the settings screen. */
final class LogController
{
    public function __invoke(Request $request, IntegrationLog $log): JsonResponse
    {
        $provider = $request->validate(['provider' => ['required', 'string', 'in:strava,graph,push,mail']])['provider'];

        return new JsonResponse(['entries' => $log->recent($provider)]);
    }
}
