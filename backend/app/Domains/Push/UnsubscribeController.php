<?php

namespace App\Domains\Push;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class UnsubscribeController
{
    public function __invoke(Request $request, PushService $push): JsonResponse
    {
        $request->validate(['endpoint' => ['required', 'string', 'max:1000']]);

        return new JsonResponse(['ok' => true, 'devices' => $push->unsubscribe($request->string('endpoint')->toString())]);
    }
}
