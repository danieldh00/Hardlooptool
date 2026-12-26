<?php

namespace App\Domains\Segments;

use App\Support\Sport;
use Illuminate\Contracts\Validation\Validator;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

final class StoreSegmentRequest extends FormRequest
{
    /**
     * @return array<string, list<mixed>>
     */
    public function rules(): array
    {
        return [
            'name' => ['required', 'string', 'max:60'],
            'sport' => ['required', Rule::enum(Sport::class)],
            'distance' => ['required', 'integer', 'min:100', 'max:100000'],
            // Only the characters of an encoded line.
            'points' => ['required', 'string', 'min:6', 'max:20000', 'regex:/\A[?-~]+\z/'],
        ];
    }

    /**
     * @return list<callable(Validator): void>
     */
    public function after(Segments $segments): array
    {
        return [static function (Validator $validator) use ($segments): void {
            if ($segments->count() >= Segments::MAX) {
                $validator->errors()->add('name', 'Er zijn al '.Segments::MAX.' segmenten; verwijder er eerst een.');
            }
        }];
    }
}
