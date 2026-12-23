<?php

require_once 'tests/units/Base.php';

use Kanboard\Plugin\LullAquarium\Plugin;
use KanboardTests\units\Base;

class PluginTest extends Base
{
    private const ROOT = __DIR__.'/..';

    private function json(string $file): array
    {
        return json_decode((string) file_get_contents(self::ROOT.'/'.$file), true);
    }

    private function entries(): array
    {
        (new Plugin($this->container))->initialize();
        $listeners = $this->container['hook']->getListeners('lull:screensavers');
        $this->assertCount(1, $listeners, 'one listener on lull:screensavers');
        return $listeners[0]();
    }

    public function testMetadata(): void
    {
        $plugin = new Plugin($this->container);
        $json = $this->json('plugin.json');
        $this->assertSame('LullAquarium', $plugin->getPluginName());
        $this->assertSame($json['name'], $plugin->getPluginName());
        $this->assertSame($json['version'], $plugin->getPluginVersion());
        $this->assertSame($json['kanboard_version'], $plugin->getCompatibleVersion());
        $this->assertSame('MIT', $plugin->getPluginLicense());
        $this->assertNotEmpty($plugin->getPluginDescription());
        $this->assertDoesNotMatchRegularExpression(
            "/function getPluginVersion\\(\\)[^{]*\\{[^}]*'\\d+\\.\\d+/",
            (string) file_get_contents(self::ROOT.'/Plugin.php'),
            'getPluginVersion() reads plugin.json; the version lives only there'
        );
    }

    public function testRequiresLullInTheShapeModMenuReads(): void
    {
        $json = $this->json('plugin.json');
        $this->assertSame(['Lull'], array_column($json['requires'], 'plugin'));
        $this->assertMatchesRegularExpression('/^\d+\.\d+\.\d+$/', $json['requires'][0]['min_version']);
        $this->assertNotEmpty($json['requires'][0]['reason']);
    }

    /** Every entry of the theme: id => [name, plays in rotation]. Out of rotation: the judges gave it under 60. */
    private const LINE_UP = [
        'aquarium' => ['Aquarium (Opus)', true],
        'aquarium-astra' => ['Aquarium (Astra)', true],
        'aquarium-fable' => ['Aquarium (Fable)', true],
        'aquarium-glm' => ['Aquarium (GLM)', false],
        'aquarium-muse' => ['Aquarium (Muse)', false],
    ];

    public function testRegistersEveryEntryOfTheTheme(): void
    {
        $entries = $this->entries();
        $this->assertSame(array_keys(self::LINE_UP), array_column($entries, 'id'));
        foreach ($entries as $entry) {
            [$name, $rotation] = self::LINE_UP[$entry['id']];
            $this->assertSame($name, $entry['name']);
            $this->assertSame($rotation, $entry['rotation'], $entry['id']);
            $this->assertSame('aquarium', $entry['collection']);
            $this->assertSame($this->json('plugin.json')['version'], $entry['version']);
        }
    }

    public function testEveryRegisteredFileShipsWithThePlugin(): void
    {
        foreach ($this->entries() as $entry) {
            foreach (['module', 'thumbnail', 'spec', 'meta'] as $kind) {
                $this->assertMatchesRegularExpression('#^plugins/LullAquarium/[A-Za-z0-9_./-]+$#', $entry[$kind]);
                $this->assertStringNotContainsString('..', $entry[$kind]);
                $this->assertFileExists(self::ROOT.'/'.substr($entry[$kind], strlen('plugins/LullAquarium/')), $entry['id'].' '.$kind);
            }
        }
    }

    /** What people see is what was judged: the entry's code is the trial's file, byte for byte. */
    public function testTrialEntriesShipTheJudgedCode(): void
    {
        foreach (glob(self::ROOT.'/entries/*/meta.json') as $file) {
            $dir = dirname($file);
            $this->assertSame(
                json_decode((string) file_get_contents($file), true)['module_sha256'],
                hash_file('sha256', $dir.'/aquarium.js'),
                basename($dir)
            );
        }
    }

    public function testTheSpecMatchesTheEntryAndLullsFormat(): void
    {
        $spec = $this->json('spec.json');
        $this->assertSame('aquarium', $spec['id']);
        $this->assertNotEmpty($spec['title']);
        $this->assertNotEmpty($spec['brief']);
        $this->assertNotEmpty($spec['rubric']);
        $ids = [];
        foreach ($spec['rubric'] as $item) {
            $this->assertMatchesRegularExpression('/^[a-z][a-z0-9-]*$/', $item['id']);
            $this->assertNotEmpty($item['text']);
            $this->assertGreaterThan(0, $item['weight']);
            $this->assertContains($item['check'], ['auto', 'judge']);
            $ids[] = $item['id'];
        }
        $this->assertSame($ids, array_unique($ids));
        foreach (['fpsMin', 'frameMsP95', 'drawCallsMax', 'trianglesMax', 'heapGrowthMaxMB'] as $budget) {
            $this->assertIsNumeric($spec['budgets'][$budget], $budget);
        }
    }

    public function testLullAcceptsEveryEntryWithoutErrorsOrWarnings(): void
    {
        if (! class_exists(\Kanboard\Plugin\Lull\Model\SaverRegistry::class)) {
            $this->markTestSkipped('Lull is not installed next to this plugin.');
        }
        (new Plugin($this->container))->initialize();
        $registry = new \Kanboard\Plugin\Lull\Model\SaverRegistry($this->container, dirname(__DIR__, 2));
        $mine = array_filter($registry->all(), static fn (array $e) => $e['plugin'] === 'LullAquarium');
        $this->assertCount(5, $mine);
        foreach ($mine as $entry) {
            $this->assertSame([], $entry['errors'], $entry['id']);
            $this->assertSame([], $entry['warnings'], $entry['id']);
            $this->assertNotEmpty($entry['meta']['model'], $entry['id']);
            $this->assertSame('v2', $entry['meta']['eval'], $entry['id'].': one eval version, so the scores compare');
            $this->assertSame($entry['meta']['score'] >= 60, $entry['rotation'], $entry['id']);
        }
    }
}
