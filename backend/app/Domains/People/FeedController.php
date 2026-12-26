<?php

namespace App\Domains\People;

use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** The feed of the signed-in account. Always the own account: receiving or sharing someone's workouts takes that person's login. */
final class FeedController
{
    public function __construct(private readonly PersonFeeds $feeds) {}

    public function status(Request $request): JsonResponse
    {
        return $this->respond(self::userId($request));
    }

    public function create(Request $request): JsonResponse
    {
        $userId = self::userId($request);

        return $this->respond($userId, ['token' => $this->feeds->create($userId)]);
    }

    public function share(Request $request): JsonResponse
    {
        $request->validate(['shared' => ['required', 'boolean']]);
        $userId = self::userId($request);
        $this->feeds->share($userId, $request->boolean('shared'));

        return $this->respond($userId);
    }

    public function remove(Request $request): JsonResponse
    {
        $userId = self::userId($request);
        $this->feeds->remove($userId);

        return $this->respond($userId);
    }

    /**
     * @param  array<string, string>  $extra
     */
    private function respond(string $userId, array $extra = []): JsonResponse
    {
        return (new JsonResponse([...$this->feeds->status($userId), ...$extra]))->header('Cache-Control', 'no-store');
    }

    private static function userId(Request $request): string
    {
        /** @var User $user */
        $user = $request->user();

        return $user->id;
    }
}
