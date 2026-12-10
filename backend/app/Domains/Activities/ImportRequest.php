<?php

namespace App\Domains\Activities;

use Illuminate\Foundation\Http\FormRequest;

/** Summaries of runs from an Apple Health export, read by the browser (1 to 2000). */
final class ImportRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return ['activities' => ['required', 'array', 'min:1', 'max:2000']];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return ['activities.*' => 'Verwacht 1 tot 2000 loopjes.'];
    }
}
