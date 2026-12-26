<?php

namespace App\Domains\Admin;

use App\Domains\History\HistoryCleaner;
use App\Domains\Trainings\TrainingCleaner;

/**
 * The register of the admin API contract (1.8.0). One source for /meta, openapi.json, input validation and routes.
 *
 * Versioning: adding a field or collection is a minor version, removing, renaming or retyping a field needs /api/admin/v2
 * next to v1. Collection and field names are therefore never changed here.
 */
final class AdminRegistry
{
    public const CONTRACT_VERSION = '1.8.0';

    /** Labels of the pain areas; the values are stored in saved data (HistoryCleaner::PAIN_AREAS). */
    private const PAIN_LABELS = [
        'voet' => 'Voet',
        'enkel' => 'Enkel',
        'achilles' => 'Achillespees',
        'kuit' => 'Kuit',
        'scheen' => 'Scheenbeen',
        'knie' => 'Knie',
        'hamstring' => 'Hamstring',
        'bovenbeen' => 'Bovenbeen (voorkant)',
        'heup' => 'Heup of lies',
        'rug' => 'Onderrug',
        'anders' => 'Anders',
    ];

    /** @var list<AdminCollection>|null */
    private static ?array $collections = null;

    /**
     * @return list<AdminCollection>
     */
    public static function collections(): array
    {
        return self::$collections ??= [self::trainings(), self::history(), self::profile(), self::activities(), self::programs()];
    }

    public static function find(string $name): ?AdminCollection
    {
        foreach (self::collections() as $collection) {
            if ($collection->name === $name) {
                return $collection;
            }
        }

        return null;
    }

    private static function trainings(): AdminCollection
    {
        return new AdminCollection('trainings', 'Trainingen', 'name', [
            new AdminField('name', 'Naam', 'text', editable: true, required: true, maxLength: TrainingCleaner::NAME_LENGTH),
            new AdminField('notes', 'Notities', 'textarea', editable: true, maxLength: TrainingCleaner::NOTES_LENGTH),
            new AdminField('items', 'Stappen', 'json', editable: true, required: true, schemaRef: '#/components/schemas/TrainingItems'),
            new AdminField('totalDuration', 'Totale duur', 'duration'),
        ]);
    }

    private static function history(): AdminCollection
    {
        $options = [];
        foreach (HistoryCleaner::PAIN_AREAS as $area) {
            $options[] = ['value' => $area, 'label' => self::PAIN_LABELS[$area]];
        }

        return new AdminCollection('history', 'Geschiedenis', 'name', [
            new AdminField('name', 'Naam', 'text', editable: true, maxLength: 80),
            new AdminField('startedAt', 'Gestart', 'datetime', editable: true, required: true, min: 1),
            new AdminField('elapsed', 'Gelopen tijd', 'duration', editable: true, required: true, min: 0, max: 24 * 3600),
            new AdminField('planned', 'Geplande tijd', 'duration', editable: true, required: true, min: 0, max: 24 * 3600),
            new AdminField('completed', 'Afgerond', 'boolean', editable: true),
            new AdminField('trainingId', 'Training', 'reference', editable: true, maxLength: 64, collection: 'trainings', description: "Id uit trainings, of 'preset-<presetId>' voor een voorbeeld- of schematraining (zie programs)"),
            new AdminField('rpe', 'Inspanning (RPE)', 'integer', editable: true, min: 1, max: 10, description: 'Ervaren inspanning 1-10, of null'),
            new AdminField('note', 'Notitie', 'textarea', editable: true, maxLength: HistoryCleaner::NOTE_LENGTH),
            new AdminField('painArea', 'Pijn', 'enum', editable: true, options: $options, description: 'Plek van pijn of klachten, of null (geen pijn)'),
            new AdminField('painLevel', 'Pijnscore', 'integer', editable: true, min: 1, max: 10, description: 'Alleen met painArea; 1-10'),
            new AdminField('distance', 'Afstand (m)', 'integer', editable: true, min: 100, max: 200000, description: 'Gelopen afstand in meters, of null'),
            new AdminField('avgHr', 'Gem. hartslag', 'integer', editable: true, min: 60, max: 230, description: 'Gemiddelde hartslag (slagen/min), of null'),
            new AdminField('activityId', 'Gekoppelde activiteit', 'text', description: "Id uit activities (bijv. 'strava-123') als het loopje met de hand aan een training is gekoppeld, anders null"),
        ]);
    }

    private static function profile(): AdminCollection
    {
        return new AdminCollection('profile', 'Profiel', 'goalName', [
            new AdminField('raceDistance', 'Wedstrijdafstand (m)', 'integer', editable: true, min: 400, max: 100000, description: 'Recente wedstrijd/tijdrit voor de zones (VDOT)'),
            new AdminField('raceTime', 'Wedstrijdtijd', 'duration', editable: true, min: 60, max: 24 * 3600),
            new AdminField('raceDate', 'Wedstrijddatum', 'text', editable: true, maxLength: 10, description: 'JJJJ-MM-DD'),
            new AdminField('maxHr', 'Max. hartslag', 'integer', editable: true, min: 120, max: 230),
            new AdminField('restHr', 'Rusthartslag', 'integer', editable: true, min: 30, max: 110),
            new AdminField('goalName', 'Doel', 'text', editable: true, maxLength: 60),
            new AdminField('goalDistance', 'Doelafstand (m)', 'integer', editable: true, min: 400, max: 100000),
            new AdminField('goalDate', 'Doeldatum', 'text', editable: true, maxLength: 10, description: 'JJJJ-MM-DD'),
            new AdminField('goalTime', 'Streeftijd', 'duration', editable: true, min: 60, max: 24 * 3600),
            new AdminField('daysPerWeek', 'Loopdagen per week', 'integer', editable: true, min: 2, max: 6),
            new AdminField('activeProgram', 'Actief schema', 'text', editable: true, maxLength: 40, description: "Sinds contract 1.7.0: id van het schema dat de loper volgt (bv. 'souplesse5k'), 'custom' = schema op maat, null = geen keuze"),
            new AdminField('vdot', 'VDOT', 'number', description: 'Berekend uit raceDistance en raceTime'),
        ], creatable: false, deletable: false);
    }

    private static function activities(): AdminCollection
    {
        return new AdminCollection('activities', 'Activiteiten (Strava)', 'name', [
            new AdminField('name', 'Naam', 'text'),
            new AdminField('sport', 'Soort', 'text'),
            new AdminField('startedAt', 'Gestart', 'datetime'),
            new AdminField('distance', 'Afstand (m)', 'integer'),
            new AdminField('movingTime', 'Beweegtijd', 'duration'),
            new AdminField('elapsedTime', 'Totale tijd', 'duration'),
            new AdminField('elevation', 'Hoogtemeters', 'integer'),
            new AdminField('avgHr', 'Gem. hartslag', 'integer'),
            new AdminField('maxHr', 'Max. hartslag', 'integer'),
            new AdminField('gearId', 'Schoen (Strava-id)', 'text'),
            new AdminField('source', 'Bron', 'text', description: "'strava', 'garmin' of 'health' (import uit Apple Health)"),
            new AdminField('bestEfforts', 'Snelste stukken', 'json', schemaRef: '#/components/schemas/BestEfforts', description: 'Snelste tijd (s) per afstand in meters, uit de per-seconde data; of null'),
        ], writable: false, creatable: false, deletable: false);
    }

    private static function programs(): AdminCollection
    {
        return new AdminCollection('programs', 'Schema’s', 'name', [
            new AdminField('name', 'Naam', 'text'),
            new AdminField('description', 'Omschrijving', 'textarea'),
            new AdminField('trainingCount', 'Aantal trainingen', 'integer', min: 0),
            new AdminField('completedCount', 'Afgerond', 'integer', min: 0),
            new AdminField('nextTraining', 'Volgende training', 'text'),
            new AdminField('trainings', 'Trainingen', 'json', schemaRef: '#/components/schemas/ProgramTrainings'),
        ], writable: false, creatable: false, deletable: false, computed: true);
    }
}
