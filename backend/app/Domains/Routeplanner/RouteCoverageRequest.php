<?php

namespace App\Domains\Routeplanner;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Query of GET /api/roads/coverage: the circle to look at.
 */
final class RouteCoverageRequest extends FormRequest
{
    /**
     * @return array<string, list<string>>
     */
    public function rules(): array
    {
        return [
            'lat' => ['required', 'numeric', 'between:-85,85'],
            'lon' => ['required', 'numeric', 'between:-180,180'],
            'radius' => ['required', 'integer', 'between:1500,30000'],
        ];
    }
}
