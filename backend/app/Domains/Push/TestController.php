<?php

namespace App\Domains\Push;

use Illuminate\Http\JsonResponse;

final class TestController
{
    public function __invoke(PushService $push): JsonResponse
    {
        return new JsonResponse($push->test());
    }
}
