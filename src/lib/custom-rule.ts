import { Plugin, TAbstractFile, TFile, TFolder } from 'obsidian';
import IconizePlugin from '@app/main';
import { CustomRule } from '@app/settings/data';
import { getFileItemTitleEl } from '@app/util';
import config from '@app/config';
import { FileItem } from '@app/@types/obsidian';
import { IconCache } from './icon-cache';
import dom from './util/dom';

export type CustomRuleFileType = 'file' | 'folder';

/**
 * Checks if the file type is equal to the `for` property of the custom rule.
 * @param rule CustomRule that will be checked.
 * @param fileType CustomRuleFileType that will be checked. Can be either `file` or `folder`.
 * @returns Boolean whether the custom rule `for` matches the file type or not.
 */
const doesMatchFileType = (
  rule: CustomRule,
  fileType: CustomRuleFileType,
): boolean => {
  return (
    rule.for === 'everything' ||
    (rule.for === 'files' && fileType === 'file') ||
    (rule.for === 'folders' && fileType === 'folder')
  );
};

/**
 * Gets the type of a file or folder from Obsidian's in-memory vault, without
 * touching the disk.
 * @param plugin Plugin instance.
 * @param fileOrPath TAbstractFile or path of the file or folder.
 * @returns The file type, or `null` if the vault does not know the path.
 */
const getFileTypeFromVault = (
  plugin: Plugin,
  fileOrPath: TAbstractFile | string,
): CustomRuleFileType | null => {
  const file =
    typeof fileOrPath === 'string'
      ? plugin.app.vault.getAbstractFileByPath?.(fileOrPath)
      : fileOrPath;
  if (!file) {
    return null;
  }

  // Checks the shape instead of using `instanceof TFolder`/`instanceof TFile`, so that
  // this also works with plain objects (e.g. in tests).
  if (Array.isArray((file as TFolder).children)) {
    return 'folder';
  }
  if (typeof (file as TFile).extension === 'string') {
    return 'file';
  }

  return null;
};

/**
 * Gets the type of a file or folder. Uses the in-memory vault first and only falls
 * back to a disk lookup when the vault does not know the path.
 * @param plugin Plugin instance.
 * @param filePath Path of the file or folder.
 * @returns Promise that resolves to the file type, or `null` if it does not exist.
 */
const getFileType = async (
  plugin: Plugin,
  filePath: string,
): Promise<CustomRuleFileType | null> => {
  const fileType = getFileTypeFromVault(plugin, filePath);
  if (fileType) {
    return fileType;
  }

  const metadata = await plugin.app.vault.adapter.stat(filePath);
  return metadata ? metadata.type : null;
};

/**
 * Checks synchronously whether a file or folder matches a custom rule.
 * @param rule CustomRule to check against the file or folder.
 * @param fileType Type of the file or folder.
 * @param filePath Path of the file or folder.
 * @returns Boolean whether the custom rule matches.
 */
const isApplicableForType = (
  rule: CustomRule,
  fileType: CustomRuleFileType,
  filePath: string,
): boolean => {
  return doesMatchFileType(rule, fileType) && doesMatchPath(rule, filePath);
};

/**
 * Determines whether a given file or folder matches a specified custom rule.
 * @param plugin Plugin instance.
 * @param rule CustomRule to check against the file or folder.
 * @param filePath String to check against the custom rule.
 * @returns Promise that resolves to `true` if the file matches the rule, `false` otherwise.
 */
const isApplicable = async (
  plugin: Plugin,
  rule: CustomRule,
  filePath: string,
): Promise<boolean> => {
  const fileType = await getFileType(plugin, filePath);
  if (!fileType) {
    return false;
  }

  return isApplicableForType(rule, fileType, filePath);
};

/**
 * Removes the icon from the custom rule from all the files and folders, if applicable.
 * @param plugin IconizePlugin instance.
 * @param rule CustomRule where the icons will be removed based on this rule.
 */
const removeFromAllFiles = async (
  plugin: IconizePlugin,
  rule: CustomRule,
): Promise<void> => {
  const nodesWithIcon = document.querySelectorAll(
    `[${config.ICON_ATTRIBUTE_NAME}="${rule.icon}"]`,
  );

  for (let i = 0; i < nodesWithIcon.length; i++) {
    const node = nodesWithIcon[i];
    // Parent element is the node which contains the data path.
    const parent = node.parentElement;
    if (!parent) {
      continue;
    }

    const dataPath = parent.getAttribute('data-path');
    if (!dataPath) {
      continue;
    }

    const fileType = await getFileType(plugin, dataPath);
    if (fileType && isApplicableForType(rule, fileType, dataPath)) {
      dom.removeIconInNode(parent);
      IconCache.getInstance().invalidate(dataPath);
    }
  }
};

/**
 * Gets all the custom rules sorted by their order property in ascending order.
 * @param plugin IconizePlugin instance.
 * @returns CustomRule array sorted by their order property in ascending order.
 */
const getSortedRules = (plugin: IconizePlugin): CustomRule[] => {
  return plugin.getSettings().rules.sort((a, b) => a.order - b.order);
};

/**
 * Tries to add all specific custom rule icons to all registered files and directories.
 * It does that by calling the {@link add} function. Custom rules should have the lowest
 * priority and will get ignored if an icon already exists in the file or directory.
 * @param plugin IconizePlugin instance.
 * @param rule CustomRule that will be applied, if applicable, to all files and folders.
 */
const addToAllFiles = async (
  plugin: IconizePlugin,
  rule: CustomRule,
): Promise<void> => {
  // Items whose type is not known by the in-memory vault need a disk lookup.
  const unresolvedItems: FileItem[] = [];

  // Draws all icons whose type is known in memory in one synchronous pass.
  for (const fileExplorer of plugin.getRegisteredFileExplorers()) {
    for (const fileItem of Object.values(fileExplorer.fileItems || {})) {
      const fileType = getFileTypeFromVault(plugin, fileItem.file);
      if (!fileType) {
        unresolvedItems.push(fileItem);
        continue;
      }

      if (isApplicableForType(rule, fileType, fileItem.file.path)) {
        addIfApplicable(
          plugin,
          rule,
          fileItem.file,
          getFileItemTitleEl(fileItem),
        );
      }
    }
  }

  await Promise.all(
    unresolvedItems.map((fileItem) =>
      add(plugin, rule, fileItem.file, getFileItemTitleEl(fileItem)),
    ),
  );
};

/**
 * Adds the icon of the custom rule to a file or folder that is already known to match
 * the rule, unless the file or folder already has an icon.
 * @param plugin IconizePlugin instance.
 * @param rule CustomRule whose icon will be added.
 * @param file TAbstractFile that will get the icon.
 * @param container HTMLElement where the icon will be added.
 * @returns Boolean whether the icon was added.
 */
const addIfApplicable = (
  plugin: IconizePlugin,
  rule: CustomRule,
  file: TAbstractFile,
  container?: HTMLElement,
): boolean => {
  if (container && dom.doesElementHasIconNode(container)) {
    return false;
  }

  // Checks if the file or directory already has an icon.
  const hasIcon = plugin.getIconNameFromPath(file.path);
  if (hasIcon) {
    return false;
  }

  IconCache.getInstance().set(file.path, {
    iconNameWithPrefix: rule.icon,
    inCustomRule: true,
  });
  dom.createIconNode(plugin, file.path, rule.icon, {
    color: rule.color,
    container,
  });
  return true;
};

/**
 * Tries to add the icon of the custom rule to a file or folder. This function also checks
 * if the file type matches the `for` property of the custom rule.
 * @param plugin IconizePlugin instance.
 * @param rule CustomRule that will be used to check if the rule is applicable to the file
 * or directory.
 * @param file TAbstractFile that will be used to possibly create the icon for.
 * @param container HTMLElement where the icon will be added if the custom rules matches.
 * @returns A promise that resolves to `true` if the icon was added, `false` otherwise.
 */
const add = async (
  plugin: IconizePlugin,
  rule: CustomRule,
  file: TAbstractFile,
  container?: HTMLElement,
): Promise<boolean> => {
  if (container && dom.doesElementHasIconNode(container)) {
    return false;
  }

  // Checks if the file or directory already has an icon.
  const hasIcon = plugin.getIconNameFromPath(file.path);
  if (hasIcon) {
    return false;
  }

  const fileType =
    getFileTypeFromVault(plugin, file) ??
    (await getFileType(plugin, file.path));
  if (!fileType || !isApplicableForType(rule, fileType, file.path)) {
    return false;
  }

  // Checks again, because another rule might have added an icon while waiting.
  return addIfApplicable(plugin, rule, file, container);
};

/**
 * Determines whether a given rule exists in a given path.
 * @param rule Rule to check for.
 * @param path Path to check in.
 * @returns True if the rule exists in the path, false otherwise.
 */
const doesMatchPath = (rule: CustomRule, path: string): boolean => {
  const toMatch = rule.useFilePath ? path : path.split('/').pop();
  try {
    // Rule is in some sort of regex.
    const regex = new RegExp(rule.rule);
    if (toMatch.match(regex)) {
      return true;
    }
  } catch {
    // Rule is not in some sort of regex, check for basic string match.
    return toMatch.includes(rule.rule);
  }

  return false;
};

/**
 * Gets all the file items that can be applied to the specific custom rule.
 * @param plugin Instance of IconizePlugin.
 * @param rule Custom rule that will be checked for.
 * @returns A promise that resolves to an array of file items that match the custom rule.
 */
const getFileItems = async (
  plugin: IconizePlugin,
  rule: CustomRule,
): Promise<FileItem[]> => {
  const fileItems: FileItem[] = [];
  for (const fileExplorer of plugin.getRegisteredFileExplorers()) {
    fileItems.push(...Object.values(fileExplorer.fileItems || {}));
  }

  const applicable = await Promise.all(
    fileItems.map((fileItem) => isApplicable(plugin, rule, fileItem.file.path)),
  );
  return fileItems.filter((_, index) => applicable[index]);
};

export default {
  getFileItems,
  doesMatchPath,
  doesMatchFileType,
  getSortedRules,
  removeFromAllFiles,
  add,
  addToAllFiles,
  isApplicable,
};
