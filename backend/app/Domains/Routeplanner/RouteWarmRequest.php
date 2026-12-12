<?php

namespace App\Domains\Routeplanner;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Body of POST /api/roads/warm: the circle to preload into the tile cache.
 */
final class RouteWarmRequest extends FormRequest
{
    /**
     * @return array<string, list<string>>
     */
    public function rules(): array
    {
        return [
            'lat' => ['required', 'numeric', 'between:-85,85'],
            'lon' => ['required', 'numeric', 'between:-180,180'],
            'radius' => ['required', 'integer', 'between:1500,20000'],
        ];
    }
}
