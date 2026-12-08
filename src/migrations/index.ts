import IconizePlugin from '@app/main';
import migrate0001 from './0001-change-migrated-true-to-1';
import migrate0002 from './0002-order-custom-rules';
import migrate0003 from './0003-inheritance-to-custom-rule';
import migrate0004 from './0004-remove-none-emoji-option';
import migrate0005 from './0005-remove-downloaded-lucide-icon-pack';

export const migrate = async (plugin: IconizePlugin): Promise<void> => {
  const dataBeforeMigration = JSON.stringify(plugin.getData());

  // eslint-disable-next-line
  // @ts-ignore - Required because an older version of the plugin saved the `migrated`
  // property as a boolean instead of a number.
  if (plugin.getSettings().migrated === true) {
    plugin.getSettings().migrated = 1;
  }

  await migrate0001(plugin);
  await migrate0002(plugin);
  await migrate0003(plugin);
  await migrate0004(plugin);
  await migrate0005(plugin);

  // Only saves when a migration changed something. Saving unconditionally on every
  // load rewrites `data.json`, which can make a sync service push this device's
  // possibly outdated data to the other devices.
  if (JSON.stringify(plugin.getData()) !== dataBeforeMigration) {
    await plugin.saveIconFolderData();
  }
};
