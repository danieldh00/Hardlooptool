<?php

namespace App\Domains\Garmin;

use App\Domains\Integrations\IntegrationHealth;
use Illuminate\Http\JsonResponse;

/** Status, save and remove of the Garmin key. The key never appears in a response. */
final class GarminController
{
    public function __construct(private readonly IntegrationHealth $health) {}

    public function status(GarminKey $key): JsonResponse
    {
        return $this->respond($key);
    }

    public function save(GarminKeyRequest $request, GarminKey $key, GarminClient $client): JsonResponse
    {
        $expires = $request->input('expiresOn');
        $value = $request->string('key')->toString();
        $client->tryKey($value);
        $key->save($value, is_string($expires) && $expires !== '' ? $expires : null);

        return $this->respond($key);
    }

    public function sync(GarminSyncRequest $request, GarminRefresh $refresh): JsonResponse
    {
        return new JsonResponse($refresh->run($request->integer('days', 30)));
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
            ...$this->health->get('garmin'),
        ]))->header('Cache-Control', 'no-store');
    }
}
