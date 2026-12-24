<?php

namespace App\Domains\Account;

use App\Models\User;
use Illuminate\Http\JsonResponse;

/**
 * Stores the athlete of the signed-in user. Per account, because the training data itself is shared (ADR 0011).
 */
final class UpdateAthleteController
{
    public function __invoke(UpdateAthleteRequest $request): JsonResponse
    {
        /** @var User $user */
        $user = $request->user();
        $user->athlete = $request->string('athlete')->toString();
        $user->save();

        return new JsonResponse(['athlete' => $user->athlete]);
    }
}
