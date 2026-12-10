<?php

namespace App\Domains\Calendar;

use Illuminate\Foundation\Http\FormRequest;

/** Detailed validation (tenant, GUID, mailbox) lives in CalendarConfig::clean, shared with the setup flow. */
final class ConfigRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'tenantId' => ['required', 'string', 'max:200'],
            'clientId' => ['required', 'string', 'max:100'],
            'clientSecret' => ['required', 'string', 'max:200'],
            'mailbox' => ['required', 'string', 'max:200'],
            'calendarId' => ['nullable', 'string', 'max:300'],
            'secretExpires' => ['nullable', 'string', 'max:40'],
        ];
    }
}
