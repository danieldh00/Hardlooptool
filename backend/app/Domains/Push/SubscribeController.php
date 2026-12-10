<?php

namespace App\Domains\Push;

use Illuminate\Http\JsonResponse;

final class SubscribeController
{
    public function __invoke(SubscribeRequest $request, PushService $push): JsonResponse
    {
        $input = $request->input('subscription');
        $subscription = is_array($input) ? Subscription::fromInput($input) : null;
        if ($subscription === null) {
            return new JsonResponse(['error' => 'invalid_request', 'message' => 'Ongeldig pushabonnement'], 422);
        }

        return new JsonResponse(['ok' => true, 'devices' => $push->subscribe($subscription)]);
    }
}
