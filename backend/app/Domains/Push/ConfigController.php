<?php

namespace App\Domains\Push;

use Illuminate\Http\JsonResponse;

final class ConfigController
{
    public function __invoke(PushService $push): JsonResponse
    {
        return (new JsonResponse($push->config()))->header('Cache-Control', 'no-store');
    }
}
