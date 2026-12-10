<?php

namespace App\Domains\Routeplanner;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Query of GET /api/route/ways: the circle the planner needs roads for.
 */
final class RouteWaysRequest extends FormRequest
{
    /**
     * @return array<string, list<string>>
     */
    public function rules(): array
    {
        return [
            'lat' => ['required', 'numeric', 'between:-85,85'],
            'lon' => ['required', 'numeric', 'between:-180,180'],
            'radius' => ['required', 'integer', 'between:100,15000'],
        ];
    }
}
