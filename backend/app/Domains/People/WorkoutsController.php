<?php

namespace App\Domains\People;

use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** Workouts per person: the own ones, and those of who shares them. Only the person can remove a workout. */
final class WorkoutsController
{
    public function __construct(private readonly PersonWorkouts $workouts) {}

    public function index(Request $request): JsonResponse
    {
        return (new JsonResponse(['workouts' => $this->workouts->latest(self::userId($request))]))->header('Cache-Control', 'no-store');
    }

    public function show(Request $request, string $id): JsonResponse
    {
        $workout = $this->workouts->find(self::userId($request), $id);
        abort_if($workout === null, 404);

        return (new JsonResponse($workout))->header('Cache-Control', 'no-store');
    }

    public function hide(Request $request, string $id): JsonResponse
    {
        abort_unless($this->workouts->hide(self::userId($request), $id), 404);

        return new JsonResponse(['ok' => true]);
    }

    private static function userId(Request $request): string
    {
        /** @var User $user */
        $user = $request->user();

        return $user->id;
    }
}
