<?php

namespace App\Domains\Calendar;

use Illuminate\Foundation\Http\FormRequest;

final class SetupRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return ['mailbox' => ['required', 'string', 'max:200', 'regex:/^[^\s@\/?#]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+$/i']];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return ['mailbox.regex' => 'Vul het e-mailadres van de agenda in'];
    }
}
