<?php

namespace App\Domains\Account;

use App\Models\User;
use Illuminate\Http\JsonResponse;

/**
 * Stores the build of the signed-in user. Per account, like the athlete itself (ADR 0024).
 */
final class UpdatePhysiqueController
{
    public function __invoke(UpdatePhysiqueRequest $request): JsonResponse
    {
        /** @var User $user */
        $user = $request->user();
        $user->height_cm = $request->amount('heightCm');
        $user->inseam_cm = $request->amount('inseamCm');
        $user->birth_year = $request->amount('birthYear');
        $user->weight_kg = $request->amount('weightKg');
        $user->save();

        return new JsonResponse([
            'heightCm' => $user->height_cm,
            'inseamCm' => $user->inseam_cm,
            'birthYear' => $user->birth_year,
            'weightKg' => $user->weight_kg,
        ]);
    }
}
