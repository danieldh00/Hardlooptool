<?php

namespace App\Domains\Watch;

use Illuminate\Foundation\Http\FormRequest;

/** POST /api/watch-app/routes: the line of a route and its name. */
final class SendRouteRequest extends FormRequest
{
    /**
     * @return array<string, list<string>>
     */
    public function rules(): array
    {
        return [
            'name' => ['required', 'string', 'max:120'],
            'points' => ['required', 'list', 'min:2', 'max:10000'],
            'points.*' => ['required', 'list', 'size:2'],
            'points.*.0' => ['required', 'numeric', 'between:-90,90'],
            'points.*.1' => ['required', 'numeric', 'between:-180,180'],
        ];
    }

    /**
     * @return non-empty-list<array{float, float}>
     */
    public function points(): array
    {
        /** @var non-empty-list<array{int|float|string, int|float|string}> $points */
        $points = $this->validated('points');

        return array_map(static fn (array $point): array => [(float) $point[0], (float) $point[1]], $points);
    }
}
