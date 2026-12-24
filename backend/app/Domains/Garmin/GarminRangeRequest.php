<?php

namespace App\Domains\Garmin;

use Illuminate\Contracts\Validation\Validator;
use Illuminate\Foundation\Http\FormRequest;

/** A date range of at most 400 days. */
final class GarminRangeRequest extends FormRequest
{
    /**
     * @return array<mixed, mixed>
     */
    public function rules(): array
    {
        return [
            'from' => ['required', 'date_format:Y-m-d'],
            'to' => ['required', 'date_format:Y-m-d', 'after_or_equal:from', 'before_or_equal:'.now('Europe/Amsterdam')->addDay()->format('Y-m-d')],
        ];
    }

    /**
     * @return list<callable(Validator): void>
     */
    public function after(): array
    {
        return [function (Validator $validator): void {
            $from = $this->input('from');
            $to = $this->input('to');
            if (is_string($from) && is_string($to) && strtotime($to) - strtotime($from) > 400 * 86_400) {
                $validator->errors()->add('to', 'Kies een periode van hoogstens 400 dagen.');
            }
        }];
    }
}
