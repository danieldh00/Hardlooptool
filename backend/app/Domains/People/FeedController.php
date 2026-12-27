<?php

namespace App\Domains\People;

use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The feed of the signed-in account. Its workouts may go to another account, and whoever sets that up arranges everything for that
 * person too: sharing goes on, and the year of birth can be filled in.
 */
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

    public function receiver(ChooseReceiverRequest $request): JsonResponse
    {
        $userId = self::userId($request);
        $this->feeds->deliverTo($userId, $request->string('receiver')->toString());

        return $this->respond($userId);
    }

    public function person(UpdateReceiverRequest $request): JsonResponse
    {
        $userId = self::userId($request);
        $this->feeds->describeOther($userId, $request->filled('athlete') ? $request->string('athlete')->toString() : null, $request->filled('birthYear') ? $request->integer('birthYear') : null);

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
