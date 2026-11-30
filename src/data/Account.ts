/**
 * 当前账号（写在代码里，测试用）。存档按账号分开：不同账号的存档、备份互不影响。
 *
 * 想开一个新账号：把 ACCOUNT 改成一个新名字（字母、数字、_、-，1~32 个），刷新页面就是全新存档；
 * 改回原来的名字，原来的存档还在。
 *
 * 浏览器 localStorage 里的键是 "rpgmore.save.<账号>.<槽号>"，备份是 "rpgmore.save.<账号>.<槽号>.bak.*"。
 * 改账号之前的旧存档在 "rpgmore.save.<槽号>"（不带账号）：账号 default 第一次启动时如果还没有存档，会把旧存档复制过来（见 core/Save 的 migrateLegacySaves）。
 *
 * 以后接服务器（计划 4.8、4.9）时账号改成登录得到，这个常量只留给本地测试。
 */
export const ACCOUNT: string = "LV001";

/** 继承旧存档（不带账号的键）的账号 */
export const LEGACY_ACCOUNT: string = "default";
