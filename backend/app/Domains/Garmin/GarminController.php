<?php

namespace App\Domains\Garmin;

use Illuminate\Http\JsonResponse;

/** Status, save and remove of the Garmin key. The key never appears in a response. */
final class GarminController
{
    public function status(GarminKey $key): JsonResponse
    {
        return $this->respond($key);
    }

    public function save(GarminKeyRequest $request, GarminKey $key): JsonResponse
    {
        $expires = $request->input('expiresOn');
        $key->save($request->string('key')->toString(), is_string($expires) && $expires !== '' ? $expires : null);

        return $this->respond($key);
    }

    public function sync(GarminSyncRequest $request, GarminSync $sync): JsonResponse
    {
        $days = $request->integer('days', 30);

        return new JsonResponse(['stored' => $sync->sync($days)]);
    }

    public function days(GarminRangeRequest $request, GarminSeries $series): JsonResponse
    {
        return (new JsonResponse($series->range($request->string('from')->toString(), $request->string('to')->toString())))
            ->header('Cache-Control', 'no-store');
    }

    public function remove(GarminKey $key): JsonResponse
    {
        $key->remove();

        return $this->respond($key);
    }

    private function respond(GarminKey $key): JsonResponse
    {
        return (new JsonResponse([
            'configured' => $key->get() !== null,
            'expiresOn' => $key->expiresOn(),
            'daysLeft' => $key->daysLeft(),
        ]))->header('Cache-Control', 'no-store');
    }
}
