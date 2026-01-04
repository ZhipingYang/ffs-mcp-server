# FFS MCP Service 需求文档

> 版本: 1.0.0
> 更新日期: 2026-01-01

---

## 1. 项目概述

### 1.1 背景

FFS (Feature Flag Service) 是一个功能开关管理服务。本项目目标是开发一个 **FFS MCP (Model Context Protocol) 服务**，使 AI 助手能够查询和管理 FFS 中的 Feature Flag 配置。

### 1.2 目标

为 AI Agent 提供标准化的 MCP 工具，实现：
- 验证 FFS Key 是否存在
- 查询 AccountId 在指定 Flag 中的配置状态
- 更新 AccountId 对应的 Flag Value

### 1.3 技术栈

| 组件 | 技术选型 |
|------|----------|
| 运行时 | Node.js / TypeScript |
| 协议 | MCP (Model Context Protocol) |
| 部署 | GitLab 私有库 |

### 1.4 FFS 服务信息

| 项目 | 值 |
|------|-----|
| 服务地址 | `http://aws16-c01-ffs01.ffs.svc.c01.eks02.k8s.aws16.lab.nordigy.ru:8080` |
| API Base | `/feature-flags/management/v1` |
| 认证 | 暂无（待确认） |

---

## 2. MCP 工具设计

### 2.1 AccountId vs ExtensionId ⭐ 重要

FFS 支持两种维度的配置：

| 维度 | 说明 | 影响范围 | 使用场景 |
|------|------|----------|----------|
| **ExtensionId** | 分机 ID，每个用户唯一 | 仅影响该用户 | 针对单个用户开启/关闭功能 |
| **AccountId** | 账户 ID，公司级别 | 影响该公司下所有用户 | 针对整个公司开启/关闭功能 |

**示例**:
| 账号 | AccountId | ExtensionId | 分机号 | 说明 |
|------|-----------|-------------|--------|------|
| dddaniel.101@xmnup.com | 1133062004 | 1133062004 | 101 | 主账户 |
| dddaniel.102@xmnup.com | 1133062004 | 1133250004 | 102 | 同公司用户 |
| dddaniel.103@xmnup.com | 1133062004 | 1133251004 | 103 | 同公司用户 |

**使用建议**:
- 用户说"给我开启功能" → 使用 **ExtensionId**（仅影响该用户）
- 用户说"给我们公司开启功能" → 使用 **AccountId**（影响公司所有人）

> **注意**: FFS 的 dimension 虽然叫 `AccountId`，但实际可以存储 ExtensionId 或 AccountId，取决于配置需求。

---

### 2.2 工具列表

| 工具名 | 用途 | 优先级 |
|--------|------|--------|
| `ffs_get_user_info` | 通过账号密码获取 AccountId 和 ExtensionId | P0 |
| `ffs_search_flag` | 搜索/验证 FFS Key | P0 |
| `ffs_check_account` | 查询 AccountId/ExtensionId 在 Flag 中的状态 | P0 |
| `ffs_update_account` | 更新 AccountId/ExtensionId 的 Flag Value | P0 |
| `ffs_get_flag_options` | 获取 Flag 所有可用 Options | P1 |

> **注意**: 用户可以直接提供 ID，也可以通过 `ffs_get_user_info` 工具获取。

---

### 2.3 工具详细设计

#### 2.3.1 `ffs_get_user_info` - 获取用户信息

**用途**: 通过 RingCentral 账号密码获取用户的 AccountId 和 ExtensionId

**输入**:
```typescript
interface FfsGetAccountIdInput {
  username: string;   // 用户邮箱，如 "user@example.com"
  password: string;   // 用户密码
}
```

**输出**:
```typescript
interface FfsGetAccountIdOutput {
  success: boolean;
  accountId: string;      // 账户 ID
  extensionId: string;    // 分机 ID
  extensionNumber: string; // 分机号
  name: string;           // 用户名称
  email: string;          // 用户邮箱
  message: string;        // 操作说明
}
```

**实现流程**:
```
1. POST /restapi/oauth/token → 获取 access_token
2. GET /restapi/v1.0/account/~ → 获取 AccountId
3. GET /restapi/v1.0/account/~/extension/~ → 获取 ExtensionId
```

**API 详情**:

| 步骤 | 端点 | 说明 |
|------|------|------|
| 获取 Token | `POST https://api-xmrupxmn.int.rclabenv.com/restapi/oauth/token` | 需要 Basic Auth + username/password |
| 获取 Account | `GET /restapi/v1.0/account/~` | Bearer Token 认证 |
| 获取 Extension | `GET /restapi/v1.0/account/~/extension/~` | Bearer Token 认证 |

**Client Credentials (长期有效)**:
```
Authorization: Basic cmVsLWFsbC1wZXJtaXNzaW9uczpqNjhtOTc5QnNtLVByeWFhcVlMYTJZLXZKb1ZESWlXTWo2OG1qeExDZHdPUHJ5YTBIb092WVktdkpxTjJBeFFsajY4bXFjMmpRZmlQcnlkSUkweE92QQ==
```

**Token 有效期**:
| 类型 | 有效期 |
|------|--------|
| access_token | 1 小时 |
| refresh_token | 7 天 |
| Client Credentials | 长期有效 |

**示例响应**:
```json
{
  "success": true,
  "accountId": "1133062004",
  "extensionId": "1133062004",
  "extensionNumber": "101",
  "name": "Daniel 1",
  "email": "dddaniel.101@xmnup.com",
  "message": "成功获取账户信息"
}
```

---

#### 2.3.2 `ffs_search_flag` - 搜索/验证 FFS Key

**用途**: 验证用户提供的 Key 是否有效，返回匹配的 Flag 列表

**输入**:
```typescript
interface FfsSearchFlagInput {
  keyword: string;  // 搜索关键词或完整 Flag ID
}
```

**输出**:
```typescript
interface FfsSearchFlagOutput {
  found: boolean;           // 是否找到匹配
  count: number;            // 匹配数量
  flags: Array<{
    id: string;             // 完整 Flag ID
    description: string;    // Flag 描述
    dataType: string;       // 数据类型: Boolean, JSON 等
    status: string;         // 状态: Active, Inactive
  }>;
  message: string;          // 操作提示
}
```

**验证逻辑**:
| 返回数量 | 处理方式 |
|----------|----------|
| 0 个 | Key 无效，提示用户重新输入 |
| 1 个 | Key 有效，直接使用 |
| 多个 | 返回列表，需用户确认 |

---

#### 2.3.3 `ffs_check_account` - 查询 ID 状态

**用途**: 检查某个 AccountId 或 ExtensionId 在指定 Flag 中的配置状态

**输入**:
```typescript
interface FfsCheckAccountInput {
  flagId: string;      // 完整 FFS Key
  id: string;          // AccountId 或 ExtensionId
  idType?: 'extension' | 'account';  // 可选，标识 ID 类型
}
```

**输出**:
```typescript
interface FfsCheckAccountOutput {
  flagId: string;                // Flag ID
  accountId: string;             // 查询的 AccountId
  exists: boolean;               // 是否存在于任何 Condition
  existsInMcpAuto: boolean;      // 是否存在于 MCP Auto Condition
  currentOption: string | null;  // 当前所在的 Option (如 "true", "false")
  allOptions: string[];          // 该 Flag 所有可用的 Options
  isUnique: boolean;             // 是否唯一存在（只在一个 Option 中）
  message: string;               // 状态说明
}
```

---

#### 2.3.4 `ffs_update_account` - 更新 ID 的 Value

**用途**: 将 AccountId 或 ExtensionId 移动到指定的 Option（通过 MCP Auto Condition）

**输入**:
```typescript
interface FfsUpdateAccountInput {
  flagId: string;        // 完整 FFS Key
  id: string;            // AccountId 或 ExtensionId
  idType?: 'extension' | 'account';  // 可选，标识 ID 类型
  targetValueId: string; // 目标 Value ID (如 "20953", "21624")
}
```

**输出**:
```typescript
interface FfsUpdateAccountOutput {
  success: boolean;
  flagId: string;
  id: string;
  idType: 'extension' | 'account';
  previousValue: string | null;  // 之前的 Value
  currentValue: string;          // 更新后的 Value
  message: string;               // 操作说明
}
```

---

### 2.4 MCP Auto Condition 设计原则

| 原则 | 说明 |
|------|------|
| **专属 Condition** | 每个 Option 对应一个 MCP Auto Condition |
| **优先级最高** | MCP Auto Conditions 的 priority 始终在最前面（1, 2, 3...） |
| **互斥原则** | 同一个 AccountId 只能存在于一个 Option 的 MCP Auto Condition 中 |
| **不影响手动配置** | MCP 只管理 `MCP Auto` 开头的 Conditions |

### 2.5 MCP Auto Condition 命名规范 ⭐

**命名格式**: `MCP Auto [ValueId]`

| 规则 | 说明 |
|------|------|
| **前缀固定** | 必须以 `MCP Auto ` 开头（用于识别 MCP 管理的 Condition） |
| **使用 Value ID** | 使用 Flag 中的 `value.id` 作为唯一标识 |
| **格式示例** | `MCP Auto [20953]`、`MCP Auto [21624]` |

**为什么使用 Value ID**:
- ✅ **唯一性**: Value ID 在 Flag 中是唯一的
- ✅ **稳定性**: 即使 Value 内容变化，ID 保持不变
- ✅ **简洁性**: 比完整的 JSON 值更短
- ✅ **可追溯**: 可以通过 ID 快速定位对应的 Option

**数据结构示例**:
```
Flag: rc-app-desktop.user.phone_hud_guides (JSON)

Rules:
├── Rule (Value ID: 21624, value: {"enable":true,"firstSignInTime":1})
│   ├── ⭐ "MCP Auto [21624]"    priority: 1  ← MCP 管理
│   ├──    "zack"                priority: 3  ← 手动配置
│   └──    "Daniel"              priority: 4  ← 手动配置
│
├── Rule (Value ID: 20953, value: {"enable":false,"firstSignInTime":0})
│   ├── ⭐ "MCP Auto [20953]"    priority: 2  ← MCP 管理
│   └──    DefaultValue
│
└── Rule (Value ID: 20955, value: {"enable":true,"firstSignInTime":3590567715})
    └── ⭐ "MCP Auto [20955]"    priority: 5  ← MCP 管理 (如需要)
```

---

## 3. 核心业务逻辑

### 3.1 更新流程

```
┌─────────────────────────────────────────────────────────────┐
│  ffs_update_account(flagId, accountId, targetOption)        │
└─────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────┐
│  1. GET /flags/{flagId}/ 获取当前配置                        │
└─────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────┐
│  2. 遍历 Rules，找到/创建 "MCP Auto Option XXX" Conditions   │
└─────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────┐
│  3. 从所有 MCP Auto Conditions 中移除 accountId（保证互斥）   │
└─────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────┐
│  4. 将 accountId 添加到目标 MCP Auto Condition              │
└─────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────┐
│  5. 重新分配 priority（MCP Auto 在最前）                     │
└─────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────┐
│  6. PUT /flags/{flagId}/ 更新配置                           │
└─────────────────────────────────────────────────────────────┘
```

### 3.2 更新逻辑详解

**Step 2: 找到/创建 MCP Auto Condition**
```
遍历所有 Rules:
  对于每个 Rule:
    检查是否存在 description 以 "MCP Auto" 开头的 Condition
    如果不存在且这个 Rule 是目标 Option → 创建新的 MCP Auto Condition
```

**Step 3: 从所有 MCP Auto Conditions 移除 AccountId**
```
遍历所有 MCP Auto Conditions:
  如果 argument 包含 accountId:
    从 argument 中移除 accountId（保证互斥）
```

**Step 4: 将 AccountId 添加到目标 MCP Auto Condition**
```
找到目标 Rule（value 匹配 targetOption）:
  找到/创建该 Rule 的 MCP Auto Condition
  将 accountId 添加到 argument
```

**Step 5: 重新分配 Priority**
```
收集所有 MCP Auto Conditions:
  分配 priority 1, 2, 3... (从小到大)
收集所有非 MCP Auto Conditions:
  分配 priority 从 MCP Auto 最大值 +1 开始
```

### 3.3 边界情况处理

| 情况 | 处理方式 |
|------|----------|
| AccountId 已在目标 Option | 跳过更新，返回成功 |
| MCP Auto Condition 不存在 | 自动创建 |
| argument 为空 | 保留空的 MCP Auto Condition |
| Flag 不存在 | 返回错误 |
| targetOption 不存在 | 返回错误，列出可用 Options |
| 网络错误 | 返回错误，包含详细信息 |

### 3.4 PUT 请求注意事项

| 字段 | 处理 |
|------|------|
| `creationTime` | ❌ 必须移除（只读） |
| `lastModifiedTime` | ✅ 必须保留（必填） |
| 其他字段 | ✅ 原样返回 |

---

## 4. FFS API 参考

### 4.1 API 概览

| 方法 | 端点 | 用途 | MCP 工具 |
|------|------|------|----------|
| GET | `/flags/?flagId={keyword}` | 搜索 Flag | `ffs_search_flag` |
| GET | `/flags/{flagId}/` | 获取单个 Flag 详情 | `ffs_check_account` |
| PUT | `/flags/{flagId}/` | 更新 Flag 配置 | `ffs_update_account` |

**Base URL**: `http://aws16-c01-ffs01.ffs.svc.c01.eks02.k8s.aws16.lab.nordigy.ru:8080/feature-flags/management/v1`

---

### 4.2 搜索 Flag

**端点**: `GET /flags/?flagId={keyword}`

**响应示例**:
```json
{
  "flags": [
    {
      "id": "rc-app-desktop.user.phone_hud_guides",
      "description": "Add FFS Control for HUD Guides",
      "dataType": "JSON",
      "status": "Active"
    }
  ],
  "paging": { "perPage": 100, "pageToken": "..." }
}
```

**验证示例**:
```
搜索: phone_hud_guides → 1 个匹配 → Key 有效 ✅
搜索: HUD_ → 多个匹配 → 需用户确认 ⚠️
搜索: invalid_key → 0 个匹配 → Key 无效 ❌
```

---

### 4.3 获取 Flag 详情

**端点**: `GET /flags/{flagId}/`

**注意**: `flagId` 必须是完整的 Key 名称

**响应示例**:
```json
{
  "id": "rc-app-desktop.user.phone_hud_guides",
  "description": "Add FFS Control for HUD Guides",
  "dataType": "JSON",
  "status": "Active",
  "rules": [
    {
      "conditions": [
        { "id": "144022", "description": "test", "priority": 2, "dimension": "AccountId", "operator": "IsOneOf", "argument": "919481004" }
      ],
      "value": { "id": "21624", "value": "{\"enable\": true}" }
    },
    {
      "conditions": [{ "id": "143002", "operator": "DefaultValue" }],
      "value": { "id": "20953", "value": "{\"enable\": false}" }
    }
  ],
  "lastModifiedTime": "2025-12-23T01:57:33.633211Z"
}
```

---

## 数据模型

### Flag 对象
| 字段 | 类型 | 说明 |
|------|------|------|
| id | String | Flag 唯一标识 (Key) |
| description | String | Flag 描述 |
| dataType | Enum | 数据类型: Boolean, String, Integer, ListString, ListInteger, JSON |
| status | Enum | 状态: Active, Inactive, Archived |
| rules | Array | 规则列表 |
| creationTime | DateTime | 创建时间 |
| lastModifiedTime | DateTime | 最后修改时间 |
| tags | Array | 标签列表 |
| public | Boolean | 是否公开 |

### Rule 对象
| 字段 | 类型 | 说明 |
|------|------|------|
| conditions | Array | 条件列表 |
| value | Object | 规则对应的值 |

### Condition 对象
| 字段 | 类型 | 说明 |
|------|------|------|
| id | String | 条件 ID |
| description | String | 条件描述 |
| priority | Integer | 优先级 |
| dimension | String | 维度: AccountId, ExtensionId, BrandId 等 |
| operator | String | 操作符: Equal, NotEqual, IsOneOf, DefaultValue 等 |
| argumentDataType | String | 参数数据类型 |
| argument | String | 参数值 |

---

### 4. 更新 Flag 配置 ⭐

**用途**: 更新指定 FFS Key 的配置（包括 rules、conditions、values 等）

**端点**: `PUT /flags/{flagId}/`

**请求示例**:
```
PUT /feature-flags/management/v1/flags/rc-app-desktop.user.phone_hud_guides/
Content-Type: application/json
```

**请求体格式**:
```json
{
  "id": "rc-app-desktop.user.phone_hud_guides",
  "description": "Add FFS Control for HUD Guides",
  "dataType": "JSON",
  "status": "Active",
  "rules": [
    {
      "conditions": [
        {
          "id": "143002",
          "operator": "DefaultValue"
        }
      ],
      "value": {
        "id": "20953",
        "value": "{\"enable\": false, \"firstSignInTime\": 0}"
      }
    },
    {
      "conditions": [
        {
          "id": "144022",
          "description": "zack",
          "priority": 2,
          "dimension": "AccountId",
          "operator": "IsOneOf",
          "argumentDataType": "ListString",
          "argument": "919481004"
        }
      ],
      "value": {
        "id": "21624",
        "value": "{\"enable\": true, \"firstSignInTime\": 1}"
      }
    }
  ],
  "lastModifiedTime": "2025-12-23T01:57:33.633211Z",
  "public": true
}
```

**响应**: 返回更新后的完整 Flag 对象，`lastModifiedTime` 会自动更新

**注意事项**:
- 请求体必须包含完整的 Flag 配置（**全量更新**，非增量）
- `rules` 数组包含所有的规则和条件
- 每个 rule 包含 `conditions` 数组和对应的 `value`
- `conditions` 中包含维度匹配规则（如 AccountId、ExtensionId 等）

#### Priority 联动更新机制 ⭐

**重要特性**: Priority 是**全局排序**的，修改一个 condition 的优先级会联动影响其他 conditions 的优先级。

| 操作 | 影响 |
|------|------|
| 将 priority 从 15 → 2 | 原来 2-14 的 conditions 优先级都 +1 |
| 将 priority 从 2 → 15 | 原来 3-15 的 conditions 优先级都 -1 |
| 交换两个 priority | 两个 conditions 互换优先级 |

**示例**:
```
操作前:                      操作后（将 Daniel Test 从 15 移到 2）:
Priority 1: Kaylee's test    Priority 1: Kaylee's test
Priority 2: Davis            Priority 2: Daniel Test  ← 新位置
Priority 3: simon's flase    Priority 3: Davis        ← 原 2 变 3
...                          Priority 4: simon's flase ← 原 3 变 4
Priority 15: Daniel Test     ...
```

**更新流程**:
```
1. GET /flags/{flagId}/ → 获取当前 Flag 完整配置
2. 前端修改 priority 值（需处理联动逻辑）
3. PUT /flags/{flagId}/ → 发送完整的修改后配置
4. Response 返回更新后的 Flag（conditions 按新 priority 排序）
```

**UI 设计注意事项**:
- 需要维护完整的 Flag 状态
- 修改 priority 时需要**自动调整**其他 conditions 的 priority
- 可考虑拖拽排序来直观调整优先级
- 保存时发送整个 Flag 对象

---

## Flag 配置结构说明

### 两种典型结构对比

#### 1. 简单 Boolean 类型（如 `enable_ai_note_filter`）

```json
{
  "id": "rc-app-desktop.user.enable_ai_note_filter",
  "description": "ai note filter",
  "dataType": "Boolean",
  "status": "Active",
  "rules": [
    {
      "conditions": [{ "id": "141020", "priority": 1, "dimension": "AccountId", "operator": "IsOneOf", "argument": "911232004" }],
      "value": { "id": "4175", "value": "true" }
    },
    {
      "conditions": [{ "id": "65880", "operator": "DefaultValue" }],
      "value": { "id": "4176", "value": "false" }
    }
  ],
  "public": true
}
```

| 项目 | 数量 | 说明 |
|------|------|------|
| Values | 2 | `true` 和 `false` |
| Rules | 2 | 1个条件规则 + 1个默认值 |

#### 2. 复杂 JSON 类型（如 `phone_hud_guides`）

- **Values**: 7 个不同的 JSON 配置
- **Rules**: 3 个有效规则（按 priority 排序）
- 每个规则可关联不同的 JSON value

| 对比项 | Boolean 类型 | JSON 类型 |
|--------|-------------|-----------|
| Values 数量 | 通常 2 个 | 可以有多个 |
| Value 格式 | `"true"` / `"false"` | 复杂 JSON 对象 |
| 适用场景 | 开关控制 | 复杂配置 |

#### 3. 复杂多条件 Boolean 类型（如 `rio_production_feature_flag`）

这是一个拥有大量 Rules 配置的 Boolean Flag 示例：

| 项目 | 数量 | 说明 |
|------|------|------|
| Values | 2 | `true` 和 `false` |
| Rules | 2 | 分别对应 true/false 两个值 |
| Conditions | 46+ | 大量条件规则按 priority 排序 |

**Rules 结构特点**:
- 一个 Rule 可以包含**多个 Conditions**
- 每个 Condition 有独立的 `priority`（数字越小优先级越高）
- 条件按优先级匹配，第一个匹配的条件决定返回值

**Condition 示例（按优先级排序）**:
```json
{
  "rules": [
    {
      "conditions": [
        { "id": "46777", "description": "Kaylee's test", "priority": 1, "dimension": "AccountId", "operator": "IsOneOf", "argument": "1040254004,8767034004..." },
        { "id": "51377", "description": "simon's flase", "priority": 3, "dimension": "AccountId", "operator": "IsOneOf", "argument": "903295004,1031519004..." },
        { "id": "80720", "description": "Yevhen experiment", "priority": 4, "dimension": "ExtensionId", "operator": "IsOneOf", "argument": "4083384004,3948201004..." }
      ],
      "value": { "id": "2900", "value": "false" }
    },
    {
      "conditions": [
        { "id": "131652", "description": "Davis", "priority": 2, "dimension": "AccountId", "operator": "IsOneOf", "argument": "1403522004,884837006..." },
        { "id": "112149", "priority": 6, "dimension": "EnvName", "operator": "Equal", "argument": "GLP-DEV-XMN,WEB-FT6-XMN" },
        { "id": "29436", "description": "For RIO Automation", "priority": 21, "operator": "SegmentMatch", "argument": "rio.automation" },
        { "id": "115341", "operator": "DefaultValue" }
      ],
      "value": { "id": "2899", "value": "true" }
    }
  ]
}
```

### Rules 配置规则详解

#### 1. Dimension 类型（维度）

| Dimension | 说明 | 示例值 |
|-----------|------|--------|
| `AccountId` | 账户 ID | `1040254004`, `8767034004` |
| `ExtensionId` | 分机 ID | `535933004`, `5933129004` |
| `EnvName` | 环境名称 | `GLP-DEV-XMN`, `WEB-FT6-XMN` |
| `BrandId` | 品牌 ID | `1210`, `1310` |
| `AppId` | 应用 ID | - |
| `GlipUserId` | Glip 用户 ID | - |
| `dimensionParameterName` | 自定义维度（通过参数名指定） | `emailDomain` |

**自定义维度示例**:
```json
{
  "id": "62616",
  "description": "Daniel Test",
  "priority": 15,
  "dimensionParameterName": "emailDomain",
  "operator": "IsOneOf",
  "argumentDataType": "ListString",
  "argument": "dddaniel,xmnup.com"
}
```

#### 2. Operator 类型（操作符）

| Operator | 说明 | 适用场景 |
|----------|------|----------|
| `Equal` | 精确匹配单个值 | 单值匹配 |
| `NotEqual` | 不等于 | 排除特定值 |
| `IsOneOf` | 在列表中（多值匹配） | 白名单 |
| `NotOneOf` | 不在列表中 | 黑名单 |
| `Contains` | 包含 | 字符串匹配 |
| `SegmentMatch` | 匹配预定义的 Segment | 复用规则组 |
| `DefaultValue` | 默认值（无条件匹配） | 兜底规则 |

**SegmentMatch 示例**:
```json
{
  "id": "29436",
  "description": "For RIO Automation",
  "priority": 21,
  "operator": "SegmentMatch",
  "argumentDataType": "ListString",
  "argument": "rio.automation"
}
```

**DefaultValue 示例**:
```json
{
  "id": "115341",
  "description": "",
  "operator": "DefaultValue"
}
```

#### 3. argumentDataType 类型（参数数据类型）

| DataType | 说明 | argument 格式示例 |
|----------|------|------------------|
| `String` | 单个字符串 | `"666129070"` |
| `Integer` | 单个整数 | `"677847070"` |
| `ListString` | 字符串列表（逗号分隔） | `"1040254004,8767034004,675509070"` |
| `ListInteger` | 整数列表（逗号分隔） | `"288751004,291860004,1665907004"` |

#### 4. Condition 完整字段说明

| 字段 | 必填 | 说明 |
|------|------|------|
| `id` | ✅ | 条件唯一标识 |
| `description` | ❌ | 条件描述（便于识别） |
| `priority` | ✅ | 优先级（数字越小越优先，全局排序） |
| `dimension` | ⚠️ | 标准维度（与 dimensionParameterName 二选一） |
| `dimensionParameterName` | ⚠️ | 自定义维度参数名 |
| `operator` | ✅ | 操作符类型 |
| `argumentDataType` | ⚠️ | 参数数据类型（DefaultValue 时不需要） |
| `argument` | ⚠️ | 参数值（DefaultValue 时不需要） |

#### 5. 配置组合示例汇总

| 场景 | Dimension | Operator | DataType | 示例 |
|------|-----------|----------|----------|------|
| 账户白名单 | AccountId | IsOneOf | ListString | 多个账户 ID 匹配 |
| 单账户匹配 | AccountId | Equal | String | 精确匹配一个账户 |
| 分机白名单 | ExtensionId | IsOneOf | ListInteger | 多个分机 ID 匹配 |
| 环境匹配 | EnvName | Equal | String | 匹配测试环境 |
| 邮箱域名 | emailDomain | IsOneOf | ListString | 匹配公司邮箱 |
| Segment 复用 | - | SegmentMatch | ListString | 匹配预定义规则组 |
| 默认兜底 | - | DefaultValue | - | 无条件匹配 |

---

### Values (可选值)
每个 Flag 可以有多个预定义的 Value，供不同的 Rule 选择使用。

### Rules (规则)
每个 Rule 由以下部分组成：
- **conditions**: 条件数组，定义何时应用此规则
- **value**: 当条件匹配时返回的值

### Conditions (条件)
| 字段 | 说明 |
|------|------|
| id | 条件唯一标识 |
| description | 条件描述（可选） |
| priority | 优先级，数字越小优先级越高 |
| dimension | 维度：AccountId, ExtensionId, BrandId, AppId, GlipUserId 等 |
| operator | 操作符：Equal, NotEqual, IsOneOf, NotOneOf, Contains, DefaultValue 等 |
| argumentDataType | 参数类型：Integer, String, ListString, ListInteger |
| argument | 参数值 |

### Operator (操作符列表)
- `Equal` / `NotEqual` - 相等/不相等
- `IsOneOf` / `NotOneOf` - 在列表中/不在列表中
- `Contains` - 包含
- `StartsWith` / `NotStartsWith` - 开头匹配
- `EndsWith` / `NotEndsWith` - 结尾匹配
- `GreaterThan` / `GreaterThanOrEqual` - 大于/大于等于
- `LessThan` / `LessThanOrEqual` - 小于/小于等于
- `SemVer*` - 语义版本比较
- `SegmentMatch` / `NotSegmentMatch` - 分段匹配
- `Percent` - 百分比
- `DefaultValue` - 默认值（无条件时使用）

---

## MCP FFS 更新方案 ⭐

### 设计原则

| 原则 | 说明 |
|------|------|
| **专属 Condition** | 每个 Option（Value）对应一个 `MCP Auto Option {Value}` 的 Condition |
| **优先级最高** | MCP Auto Conditions 的 priority 始终在最前面（1, 2, 3...） |
| **互斥原则** | 同一个 AccountId 只能存在于一个 Option 中 |
| **不影响手动配置** | MCP 只管理 `MCP Auto` 开头的 Conditions |

### 数据结构示例

```
Flag: rio_production_feature_flag (Boolean)

Rules:
├── Rule 1 (value: "true")
│   ├── Condition: "MCP Auto Option True"   priority: 1  ← MCP 管理
│   ├── Condition: "Davis"                  priority: 3
│   └── ... 其他手动配置
│
└── Rule 2 (value: "false")
    ├── Condition: "MCP Auto Option False"  priority: 2  ← MCP 管理
    ├── Condition: "Kaylee's test"          priority: 4
    └── ... 其他手动配置
```

### MCP 工具设计

#### 1. 查询工具: `ffs_check_account`

**用途**: 检查某个 AccountId 在指定 Flag 中的状态

**输入**:
```typescript
interface FfsCheckAccountInput {
  flagId: string;      // FFS Key
  accountId: string;   // 要查询的 AccountId
}
```

**输出**:
```typescript
interface FfsCheckAccountOutput {
  exists: boolean;               // 是否存在于任何 MCP Auto Condition
  currentOption: string | null;  // 当前所在的 Option (如 "true", "false")
  allOptions: string[];          // 该 Flag 所有可用的 Options
  isUnique: boolean;             // 是否唯一存在（只在一个 Option 中）
}
```

#### 2. 更新工具: `ffs_update_account`

**用途**: 将 AccountId 移动到指定的 Option

**输入**:
```typescript
interface FfsUpdateAccountInput {
  flagId: string;       // FFS Key
  accountId: string;    // 要更新的 AccountId
  targetOption: string; // 目标 Option (如 "true", "false")
}
```

**输出**:
```typescript
interface FfsUpdateAccountOutput {
  success: boolean;
  previousOption: string | null;  // 之前的 Option
  currentOption: string;          // 更新后的 Option
  message: string;                // 操作说明
}
```

### 更新逻辑流程

```
1. GET /flags/{flagId}/ 获取当前配置

2. 遍历所有 Rules，找到所有 "MCP Auto Option XXX" Conditions
   - 如果不存在，为每个 Value 创建一个

3. 从所有 MCP Auto Conditions 中移除该 AccountId（保证互斥）

4. 将 AccountId 添加到目标 MCP Auto Condition 的 argument 中

5. 重新分配 priority，确保 MCP Auto Conditions 在最前面:
   - MCP Auto Option True:  priority 1
   - MCP Auto Option False: priority 2
   - 其他 Conditions:       priority 3, 4, 5...

6. PUT /flags/{flagId}/ 更新配置
```

### 实现伪代码

```typescript
async function ffsUpdateAccount(flagId: string, accountId: string, targetOption: string) {
  // 1. 获取当前配置
  const flag = await getFlag(flagId);

  // 2. 收集所有 MCP Auto Conditions（每个 Rule 一个）
  const mcpConditions: Map<string, Condition> = new Map();

  for (const rule of flag.rules) {
    const mcpCond = rule.conditions.find(c =>
      c.description?.startsWith('MCP Auto Option')
    );

    if (mcpCond) {
      mcpConditions.set(rule.value.value, mcpCond);
    } else {
      // 创建新的 MCP Auto Condition
      const newCond = {
        description: `MCP Auto Option ${rule.value.name || rule.value.value}`,
        dimension: 'AccountId',
        operator: 'IsOneOf',
        argumentDataType: 'ListString',
        argument: ''
      };
      rule.conditions.push(newCond);
      mcpConditions.set(rule.value.value, newCond);
    }
  }

  // 3. 从所有 MCP Auto Conditions 中移除 accountId
  for (const [optionValue, cond] of mcpConditions) {
    if (cond.argument) {
      const ids = cond.argument.split(',').filter(id => id !== accountId);
      cond.argument = ids.join(',');
    }
  }

  // 4. 添加到目标 Option
  const targetCond = mcpConditions.get(targetOption);
  if (!targetCond) {
    throw new Error(`Option "${targetOption}" not found`);
  }

  const targetIds = targetCond.argument ? targetCond.argument.split(',') : [];
  targetIds.push(accountId);
  targetCond.argument = targetIds.filter(Boolean).join(',');

  // 5. 重新分配 priority
  let mcpPriority = 1;
  let otherPriority = mcpConditions.size + 1;

  for (const rule of flag.rules) {
    for (const cond of rule.conditions) {
      if (cond.description?.startsWith('MCP Auto Option')) {
        cond.priority = mcpPriority++;
      } else if (cond.operator !== 'DefaultValue') {
        cond.priority = otherPriority++;
      }
    }
  }

  // 6. 更新 Flag
  return await updateFlag(flagId, flag);
}
```

### 边界情况处理

| 情况 | 处理方式 |
|------|----------|
| AccountId 已在目标 Option | 跳过，返回成功 |
| MCP Auto Condition 不存在 | 自动创建 |
| argument 为空（移除最后一个 ID） | 保留空的 MCP Auto Condition |
| Flag 不存在 | 返回错误 |
| targetOption 不存在 | 返回错误，列出可用 Options |

---

## 待探索

- [x] 更新 Flag 配置的 API (PUT) - 全量更新，支持 Priority 联动
- [ ] Segments 相关 API
- [ ] Configuration 相关 API
- [ ] 认证机制 (目前未发现需要认证)
- [ ] 错误处理格式
- [ ] 创建 Flag API (POST)
- [ ] 删除 Flag API (DELETE)

