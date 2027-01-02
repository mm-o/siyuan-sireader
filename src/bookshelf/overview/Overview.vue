<template>
  <div ref="rootRef" class="ov-root">
    <header class="ov-top">
      <div class="ov-brand">
        <svg class="ov-logo"><use href="#siyuan-reader-icon" xlink:href="#siyuan-reader-icon" /></svg>
        <b>{{ t('brand', '思阅') }}</b>
        <span class="ov-month">{{ monthLabel }} · {{ monthText }}</span>
      </div>

      <div v-if="enableWeread || enableRss" class="ov-source">
        <button type="button" :class="{ on: sourceFilter === 'local' }" @click="sourceFilter = 'local'">
          {{ t('local', '本地') }}<em>{{ books.length }}</em>
        </button>
        <button
          v-if="enableWeread"
          type="button"
          :class="{ on: sourceFilter === 'weread' }"
          :title="wereadBooks.length ? t('wereadConnected', '微信读书云端书架') : t('wereadDisconnected', '连接微信读书')"
          @click="sourceFilter = 'weread'"
        >
          {{ t('weread', '微信读书') }}<em v-if="wereadBooks.length">{{ wereadBooks.length }}</em>
        </button>
        <button v-if="enableRss" type="button" :class="{ on: sourceFilter === 'rss' }" @click="sourceFilter = 'rss'">
          {{ t('rss', '订阅') }}<em v-if="rssUnreadCount">{{ rssUnreadCount }}</em>
        </button>
      </div>

      <span class="ov-sp" />

      <div v-if="sourceFilter !== 'rss'" class="ov-search">
        <MotionIcon icon="search" />
        <input
          v-model="keyword"
          :placeholder="sourceFilter === 'weread' ? t('wereadSearchPlaceholder', '筛选当前列表 / 回车搜微信书城') : t('searchPlaceholder', '搜索书名 / 作者 / 标签')"
          @keyup.enter="sourceFilter === 'weread' && runWereadSearch()"
        />
        <button v-if="keyword" class="ov-clear" type="button" @click="keyword = ''">
          <MotionIcon icon="x" />
        </button>
      </div>

      <button v-if="sourceFilter !== 'rss'" class="ov-iconbtn ariaLabel" type="button" data-position="south" data-tooltip-encoding="none" :aria-label="t('refresh', '刷新')" @click="reload">
        <MotionIcon icon="refresh-cw" />
      </button>
      <button class="ov-iconbtn ariaLabel" type="button" data-position="south" data-tooltip-encoding="none" :aria-label="isFullscreen ? t('exitFullscreen', '退出全屏') : t('fullscreen', '全屏')" @click="toggleFullscreen">
        <MotionIcon :icon="isFullscreen ? 'minimize-2' : 'maximize-2'" />
      </button>
      <template v-if="sourceFilter === 'local'">
        <button class="ov-batch-btn" :class="{ on: irDueCount > 0 }" type="button" :title="t('irTitle', '渐进阅读')" @click="sheet = 'ir'">
          <MotionIcon icon="dices" />{{ t('irRoam', '漫游') }}
          <span v-if="irDueCount" class="ov-dot">{{ irDueCount }}</span>
        </button>
        <button class="ov-batch-btn" :class="{ on: batchOn }" type="button" @click="toggleBatch">
          <MotionIcon icon="check" />{{ t('batch', '批量') }}
        </button>
        <button class="ov-import" type="button" @click="panelOpen = true">
          <MotionIcon icon="download" />{{ t('import', '导入') }}
        </button>
      </template>
      <template v-else-if="sourceFilter === 'weread'">
        <button class="ov-batch-btn" :class="{ on: !wereadConnected }" type="button" @click="openWereadKeySheet">
          <MotionIcon icon="settings" />{{ wereadConnected ? 'API Key' : t('connectWeread', '连接微信读书') }}
        </button>
        <button class="ov-import" type="button" :disabled="wereadSyncing || !wereadBooks.length" @click="syncWereadShelf">
          <MotionIcon icon="download" />{{ wereadSyncText || t('wereadSyncToSiyuan', '同步到思源') }}
        </button>
      </template>
    </header>

    <RssHub v-if="enableRss && sourceFilter === 'rss'" />

    <template v-else>
    <StatPanel
      :open="statOpen"
      @update:open="handleToggleStat"
      :i18n="props.i18n"
      :stats="stats"
      :books="books"
      :daily="daily"
      :today-seconds="todaySeconds"
      :week-seconds="summary.weekSeconds"
      :total-seconds="totalSeconds"
      :streak="summary.streak"
      :top-books="topBooks"
      :weread="enableWeread ? wereadMeta : undefined"
      @open="openBook"
    />

    <div class="ov-toolbar">
      <div v-if="sourceFilter === 'local'" class="ov-seg">
        <button
          v-for="opt in statusOptions"
          :key="opt.value"
          type="button"
          :class="{ on: statusFilter === opt.value }"
          @click="statusFilter = opt.value"
        >{{ opt.label }}<em>{{ opt.count }}</em></button>
      </div>
      <div v-else class="ov-seg">
        <button
          v-for="opt in wereadTabOptions"
          :key="opt.value"
          type="button"
          :class="{ on: wereadTab === opt.value }"
          @click="wereadTab = opt.value"
        >{{ opt.label }}<em v-if="opt.count">{{ opt.count }}</em></button>
      </div>

      <div class="ov-sorts">
        <button
          v-for="s in sorts"
          :key="s.value"
          type="button"
          class="ov-sort"
          :class="{ on: sortBy === s.value }"
          @click="pickSort(s.value)"
        >
          {{ s.label }}
          <MotionIcon v-if="sortBy === s.value" icon="chevron-down" class="ov-sort-arrow" :style="{ transform: reverse ? 'rotate(180deg)' : 'none' }" />
        </button>
      </div>

      <span class="ov-sp" />

      <button class="ov-chip" :class="{ on: filterCount > 0 }" type="button" @click="sheet = 'filter'">
        <MotionIcon icon="sliders-horizontal" />
        {{ t('filter', '筛选') }}<span v-if="filterCount" class="ov-dot">{{ filterCount }}</span>
      </button>

      <div class="ov-views">
        <button
          v-for="v in VIEWS"
          :key="v.value"
          type="button"
          class="ov-view ariaLabel"
          :class="{ on: viewMode === v.value }"
          data-position="south"
          data-tooltip-encoding="none"
          :aria-label="v.label"
          @click="viewMode = v.value"
        >
          <MotionIcon :icon="v.icon" />
        </button>
      </div>
    </div>

    <div v-if="batchOn" class="ov-bulk">
      <b>{{ t('selectedPrefix', '已选') }} {{ selected.length }} {{ t('bookUnit', '本') }}</b>
      <button type="button" class="ov-bulk-btn" @click="bulkPatch({ status: 'reading' })">{{ t('markReading', '标为在读') }}</button>
      <button type="button" class="ov-bulk-btn" @click="bulkPatch({ status: 'finished' })">{{ t('markFinished', '标为读完') }}</button>
      <button type="button" class="ov-bulk-btn" @click="bulkPatch({ status: 'unread' })">{{ t('markUnread', '标为未读') }}</button>
      <span class="ov-sep-line" />
      <button v-for="n in 5" :key="n" type="button" class="ov-bulk-btn" @click="bulkPatch({ rating: n })">{{ '★'.repeat(n) }}</button>
      <span class="ov-sep-line" />
      <select v-if="groups.length" class="ov-bulk-select" @change="onBulkGroup">
        <option value="">{{ t('addToGroup', '加入分组…') }}</option>
        <option v-for="g in groups" :key="g.id" :value="g.id">{{ g.name }}</option>
      </select>
      <button type="button" class="ov-bulk-btn" @click="bulkToggleIR(true)">{{ t('irAdd', '加入渐进') }}</button>
      <button type="button" class="ov-bulk-btn is-danger" @click="bulkRemove">{{ t('delete', '删除') }}</button>
      <span class="ov-sp" />
      <button type="button" class="ov-bulk-btn" @click="selectAll">{{ t('selectAll', '全选') }}</button>
      <button type="button" class="ov-bulk-btn" @click="toggleBatch">{{ t('exitBatch', '退出') }}</button>
    </div>

    <div v-if="sourceFilter === 'local'" class="ov-groups">
      <span class="ov-groups-label">{{ t('groups', '分组') }}</span>
      <button type="button" class="ov-gchip" :class="{ on: !activeGroup }" @click="activeGroup = ''">
        {{ t('all', '全部') }}<em>{{ allBooks.length }}</em>
      </button>
      <button
        v-for="g in groups"
        :key="g.id"
        type="button"
        class="ov-gchip"
        :class="{ on: activeGroup === g.id, 'is-smart': g.type === 'smart' }"
        @click="activeGroup = g.id"
        @contextmenu="showGroupMenu(g, $event)"
        @dblclick="openRenameGroup(g)"
      >
        <MotionIcon :icon="g.type === 'smart' ? 'zap' : (activeGroup === g.id ? 'folder-open' : 'folder')" />
        {{ g.name }}<em>{{ groupCounts[g.id] || 0 }}</em>
      </button>
      <span class="ov-sp" />
      <button type="button" class="ov-gadd" @click="openCreateGroup">
        <MotionIcon icon="plus" />{{ t('newGroup', '新建分组') }}
      </button>
    </div>
    <div v-else-if="wereadTab === 'shelf' && wereadArchives.length" class="ov-groups">
      <span class="ov-groups-label">{{ t('groups', '分组') }}</span>
      <button type="button" class="ov-gchip" :class="{ on: !wereadArchive }" @click="wereadArchive = ''">
        {{ t('all', '全部') }}<em>{{ wereadBooks.length }}</em>
      </button>
      <button
        v-for="a in wereadArchives"
        :key="a.id"
        type="button"
        class="ov-gchip"
        :class="{ on: wereadArchive === a.id }"
        @click="wereadArchive = a.id"
      >
        <MotionIcon :icon="wereadArchive === a.id ? 'folder-open' : 'folder'" />
        {{ a.name }}<em>{{ a.count }}</em>
      </button>
    </div>

    <div
      class="ov-wall-wrap"
      :class="{ 'is-scroll': viewMode === 'shelf', 'is-drag': dragging }"
      @dragenter.prevent="onDragEnter"
      @dragover.prevent
      @dragleave="onDragLeave"
      @drop.prevent="onDrop"
    >
      <div class="ov-wall-head">
        <b>{{ activeGroupName }}</b>
        <span>{{ sorted.length }} {{ t('bookUnit', '本') }} · {{ sortLabel }}</span>
        <span class="ov-sp" />
        <div v-if="viewMode === 'shelf'" class="ov-mat-seg" role="group" :aria-label="t('shelfMaterial', '书架材质')">
          <button type="button" :class="{ on: shelfMaterial === 'none' }" @click="setShelfMaterial('none')">{{ t('materialNone', '极简') }}</button>
          <button type="button" :class="{ on: shelfMaterial === 'wood' }" @click="setShelfMaterial('wood')">{{ t('materialWood', '木质') }}</button>
          <button type="button" :class="{ on: shelfMaterial === 'glass' }" @click="setShelfMaterial('glass')">{{ t('materialGlass', '液态玻璃') }}</button>
        </div>
        <span v-if="batchOn" class="ov-hint">{{ t('batchHint', '点击书籍即可勾选') }}</span>
      </div>
      <template v-if="sorted.length">
        <ShelfWall
          v-if="viewMode === 'shelf'"
          :books="sorted"
          :row-height="rowHeight"
          :focus-url="focused?.url || ''"
          :selected="selected"
          :material="shelfMaterial"
          @focus="focused = $event"
          @open="onBookOpen"
          @menu="showMenu"
        />
        <component :is="View" v-else v-bind="listProps" @book-click="onBookOpen" @book-menu="showMenu" />
      </template>
      <div v-else class="ov-empty">
        <template v-if="sourceFilter === 'weread'">
          <p v-if="!wereadConnected">{{ t('wereadConnectHint', '连接微信读书 Agent API 后，可在此直接同步书架、笔记与在线阅读') }}</p>
          <p v-else-if="wereadTab === 'search'">{{ wereadSearching ? t('wereadSearchingStore', '正在搜索微信读书书城…') : t('wereadSearchStoreHint', '在顶部搜索框输入书名或作者，按回车搜索微信读书书城') }}</p>
          <p v-else>{{ keyword ? t('emptySearch', '没有找到匹配的书') : t('wereadNoData', '暂无微信读书数据') }}</p>
          <button v-if="!wereadConnected" class="ov-primary" type="button" @click="openWereadKeySheet">{{ t('wereadConfigApiKey', '配置 API Key') }}</button>
        </template>
        <template v-else>
          <p>{{ keyword ? t('emptySearch', '没有找到匹配的书') : t('emptyGroup', '这一组还没有书') }}</p>
          <button v-if="!keyword" class="ov-primary" type="button" @click="panelOpen = true">{{ t('importFirst', '导入第一本书') }}</button>
        </template>
      </div>
    </div>

    <div class="ov-bottom">
      <section class="ov-card ov-now">
        <div class="ov-cover" :style="{ background: displayBook ? coverGradient(displayBook) : 'var(--ov-track)' }">
          <img v-if="displayCover" :src="displayCover" :alt="displayBook?.title" loading="lazy" />
        </div>
        <div class="ov-now-info">
          <div class="ov-k">{{ displayBook ? t('currentReading', '当前在读') : t('noReading', '还没有在读书') }}</div>
          <div class="ov-now-title" :title="displayBook?.title">{{ displayBook?.title || t('pickOne', '挑一本开始吧') }}</div>
          <div class="ov-now-sub">
            <template v-if="displayBook">
              <span class="ov-tag" :class="statusClass(displayBook.status)">{{ statusText(displayBook.status) }}</span>
              <span v-if="displayBook.progress">{{ Math.round(displayBook.progress) }}%</span>
              <span v-if="authorOf(displayBook)">· {{ authorOf(displayBook) }}</span>
            </template>
            <span v-else>{{ t('fromShelf', '从上面的书架里点一本') }}</span>
          </div>
        </div>
        <div class="ov-now-actions">
          <button v-if="displayBook" class="ov-iconbtn" type="button" :aria-label="t('detail', '详情')" @click="openDetail(displayBook)">
            <MotionIcon icon="info" />
          </button>
          <button v-if="displayBook" class="ov-primary" type="button" @click="openBook(displayBook)">
            {{ displayBook.status === 'finished' ? t('reRead', '重新阅读') : t('continueRead', '继续阅读') }}
            <MotionIcon icon="chevron-right" />
          </button>
          <div v-if="displayBook" class="ov-pager">
            <button type="button" :aria-label="t('prevBook', '上一本')" @click="step(-1)"><MotionIcon icon="chevron-left" /></button>
            <b>{{ focusedCode }}</b><span>/ {{ sorted.length }}</span>
            <button type="button" :aria-label="t('nextBook', '下一本')" @click="step(1)"><MotionIcon icon="chevron-right" /></button>
          </div>
        </div>
        <div v-if="displayBook" class="ov-now-bar">
          <span :style="{ width: `${Math.max(3, displayBook.progress || 0)}%`, background: progressColor(displayBook) }" />
        </div>
      </section>

      <section class="ov-card ov-goal">
        <div class="ov-goal-left">
          <div class="ov-ring" :style="{ background: ring }">
            <div class="ov-ring-inner"><b>{{ Math.round(percent) }}<em>%</em></b></div>
          </div>
          <div class="ov-goal-text">
            <div class="ov-k">{{ t('todayGoal', '今日目标') }} {{ dailyTarget }} {{ t('minuteUnit', '分钟') }}</div>
            <div class="ov-goal-value">{{ todayText }}</div>
            <div class="ov-goal-sub">
              <span v-if="percent < 100">{{ t('remainPrefix', '还差') }} {{ restText }}</span>
              <span v-else class="ov-ok">{{ t('achieved', '已达成') }}</span>
              <span class="ov-sep">·</span>
              <span>{{ t('streakPrefix', '连续') }} {{ summary.streak }} {{ t('dayUnit', '天') }}</span>
            </div>
          </div>
        </div>
        <div class="ov-goal-right">
          <div class="ov-bar-track"><span :style="{ width: `${percent}%` }" /></div>
          <div class="ov-goal-meta">
            <span>{{ t('weekLabel', '本周') }} {{ weekText }}</span>
            <span>{{ t('avgLabel', '日均') }} {{ avgText }}</span>
            <span>{{ stats.total }} {{ t('bookUnit', '本') }}</span>
          </div>
          <div class="ov-targets">
            <button v-for="m in TARGETS" :key="m" type="button" class="ov-target" :class="{ on: dailyTarget === m }" @click="setTarget(m)">{{ m }}m</button>
            <button type="button" class="ov-target ov-target--note" @click="emit('open-notes')">{{ t('takeNote', '记笔记') }}</button>
          </div>
        </div>
      </section>
    </div>
    </template>

    <SheetModal v-if="panelOpen" :title="t('importTitle', '添加内容')" size="lg" :i18n="props.i18n" @close="panelOpen = false">
      <ImportPanel :groups="groups" :i18n="props.i18n" @close="panelOpen = false" @done="onImported" />
    </SheetModal>

    <SheetModal v-if="groupDialog" :title="groupDialog.mode === 'create' ? t('newGroup', '新建分组') : t('renameGroup', '重命名分组')" size="sm" :i18n="props.i18n" @close="groupDialog = null">
      <div class="ov-frow">
        <span class="ov-lb">{{ t('groupName', '名称') }}</span>
        <input v-model="groupDialog.name" class="b3-text-field ov-input" :placeholder="t('groupNamePlaceholder', '分组名称')" @keyup.enter="saveGroupDialog" />
      </div>
      <template #footer>
        <button class="b3-button b3-button--outline" type="button" @click="groupDialog = null">{{ t('cancel', '取消') }}</button>
        <span class="ov-sp" />
        <button class="b3-button b3-button--text" type="button" :disabled="!groupDialog.name.trim()" @click="saveGroupDialog">
          {{ groupDialog.mode === 'create' ? t('create', '创建') : t('save', '保存') }}
        </button>
      </template>
    </SheetModal>

    <SheetModal v-if="sheet === 'detail' && detailBook" :title="t('detailTitle', '书籍详情')" :size="detailBook.url.startsWith('weread://') ? 'lg' : 'sm'" :i18n="props.i18n" @close="sheet = null">
      <WereadDetail v-if="detailBook.url.startsWith('weread://')" :book="detailBook" @pick="detailBook = $event" @close="sheet = null" />
      <template v-else>
      <div class="ov-detail">
        <div class="ov-detail-cover" :style="{ background: coverGradient(detailBook) }">
          <img v-if="getBookCoverUrl(detailBook)" :src="getBookCoverUrl(detailBook)" :alt="detailBook.title" />
        </div>
        <div class="ov-detail-meta">
          <div class="ov-detail-title">{{ detailBook.title }}</div>
          <div class="ov-detail-author">{{ authorOf(detailBook) || t('unknownAuthor', '未知作者') }}</div>
          <div class="ov-detail-tags">
            <span class="ov-tag" :class="statusClass(detailBook.status)">{{ statusText(detailBook.status) }}</span>
            <span v-if="detailBook.progress">{{ Math.round(detailBook.progress) }}%</span>
          </div>
        </div>
      </div>
      <div class="ov-detail-rows">
        <div><span>{{ t('format', '格式') }}</span><b>{{ (detailBook.format || '-').toUpperCase() }}</b></div>
        <div><span>{{ t('size', '大小') }}</span><b>{{ sizeText(detailBook.size || 0) }}</b></div>
        <div><span>{{ t('progress', '进度') }}</span><b>{{ detailBook.status === 'finished' ? '100%' : `${Math.round(detailBook.progress || 0)}%` }}</b></div>
        <div><span>{{ t('totalTime', '累计时长') }}</span><b>{{ fmt(detailBook.time || 0) }}</b></div>
        <div><span>{{ t('ratingLabel', '评分') }}</span><b>{{ detailBook.rating ? `${detailBook.rating} ★` : t('notRated', '未评') }}</b></div>
        <div><span>{{ t('annotation', '标注') }}</span><b>{{ detailBook.annotationCount || 0 }}</b></div>
        <div><span>{{ t('addedAt', '添加') }}</span><b>{{ dateText(detailBook.added || 0) }}</b></div>
        <div><span>{{ t('lastRead', '最近阅读') }}</span><b>{{ dateText(detailBook.read || 0) }}</b></div>
      </div>
      <div v-if="(detailBook.tags || []).length" class="ov-frow">
        <span class="ov-lb">{{ t('tags', '标签') }}</span>
        <div class="ov-chips"><span v-for="tg in detailBook.tags" :key="tg" class="ov-tagbtn">#{{ tg }}</span></div>
      </div>
      </template>
      <template v-if="!detailBook.url.startsWith('weread://')" #footer>
        <button class="b3-button b3-button--outline" type="button" @click="sheet = null">{{ t('close', '关闭') }}</button>
        <button class="b3-button b3-button--outline" type="button" @click="toggleBookIR(detailBook)">
          {{ detailBook.ir?.enabled ? t('irRemove', '移出渐进') : t('irAdd', '加入渐进') }}
        </button>
        <span class="ov-sp" />
        <button class="b3-button b3-button--text" type="button" @click="openBook(detailBook)">{{ t('openRead', '打开阅读') }}</button>
      </template>
    </SheetModal>

    <SheetModal v-if="sheet === 'weread-key'" :title="t('wereadAgentApi', '微信读书 Agent API')" size="sm" :i18n="props.i18n" @close="sheet = null">
      <div class="ov-frow">
        <span class="ov-lb">API Key</span>
        <div class="ov-key-box">
          <input v-model.trim="wereadKeyInput" :type="wereadKeyVisible ? 'text' : 'password'" autocomplete="off" class="b3-text-field ov-input" :placeholder="t('wereadApiKeyPlaceholder', 'wrk- 开头的微信读书 API Key')" @keyup.enter="saveWereadKey" />
          <button class="ov-iconbtn ariaLabel" type="button" data-position="north" data-tooltip-encoding="none" :aria-label="wereadKeyVisible ? t('wereadHideApiKey', '隐藏 API Key') : t('wereadShowApiKey', '显示 API Key')" @click="wereadKeyVisible = !wereadKeyVisible">
            <MotionIcon :icon="wereadKeyVisible ? 'eye-off' : 'eye'" />
          </button>
          <button v-if="wereadKeyInput" class="ov-iconbtn ariaLabel" type="button" data-position="north" data-tooltip-encoding="none" :aria-label="t('wereadCopyApiKey', '复制 API Key')" @click="copyWereadKey">
            <MotionIcon icon="copy" />
          </button>
        </div>
      </div>
      <p class="ov-muted" style="margin:6px 0 0">{{ t('wereadApiKeyGuide', '前往微信读书官方 Skill 页面扫码生成 Key，保存后即可同步云端书架、笔记与阅读统计。') }}</p>
      <template #footer>
        <button class="b3-button b3-button--outline" type="button" @click="openWereadKeyHelp">{{ t('wereadGetApiKey', '获取 API Key') }}</button>
        <span class="ov-sp" />
        <button class="b3-button b3-button--outline" type="button" @click="sheet = null">{{ t('cancel', '取消') }}</button>
        <button class="b3-button b3-button--text" type="button" :disabled="wereadTesting" @click="saveWereadKey">{{ wereadTesting ? t('testing', '测试中…') : t('testAndSave', '测试并保存') }}</button>
      </template>
    </SheetModal>

    <SheetModal v-if="sheet === 'edit' && editBook" :title="t('editTitle', '编辑书籍')" :subtitle="editBook.title" size="md" :i18n="props.i18n" @close="sheet = null">
      <div class="ov-edit-head">
        <div class="ov-edit-cover" :style="{ background: coverGradient(editBook) }">
          <img v-if="editForm.cover || getBookCoverUrl(editBook)" :src="editForm.cover || getBookCoverUrl(editBook)" :alt="editBook.title" />
        </div>
        <div class="ov-edit-meta">
          <div class="ov-detail-title">{{ editForm.title || editBook.title }}</div>
          <div class="ov-detail-author">{{ editForm.author || t('unknownAuthor', '未知作者') }}</div>
          <div class="ov-detail-tags">
            <span>{{ (editBook.format || '-').toUpperCase() }}</span>
            <span v-if="editBook.size">· {{ sizeText(editBook.size) }}</span>
          </div>
        </div>
      </div>

      <div class="ov-frow">
        <span class="ov-lb">{{ t('title', '书名') }}</span>
        <input v-model="editForm.title" class="b3-text-field ov-input" :placeholder="t('title', '书名')" />
      </div>
      <div class="ov-frow">
        <span class="ov-lb">{{ t('author', '作者') }}</span>
        <input v-model="editForm.author" class="b3-text-field ov-input" :placeholder="t('author', '作者')" />
      </div>
      <div class="ov-frow">
        <span class="ov-lb">{{ t('cover', '封面') }}</span>
        <input v-model="editForm.cover" class="b3-text-field ov-input" :placeholder="t('coverPlaceholder', '图片地址或 assets 路径，留空用默认封面')" />
      </div>
      <div class="ov-frow">
        <span class="ov-lb">{{ t('statusLabel', '状态') }}</span>
        <div class="ov-chips">
          <button
            v-for="s in STATUS_LIST"
            :key="s.value"
            type="button"
            class="ov-tagbtn"
            :class="{ on: editForm.status === s.value }"
            @click="editForm.status = s.value"
          >{{ s.label }}</button>
        </div>
      </div>
      <div class="ov-frow">
        <span class="ov-lb">{{ t('ratingLabel', '评分') }}</span>
        <div class="ov-chips">
          <button type="button" class="ov-tagbtn" :class="{ on: !editForm.rating }" @click="editForm.rating = 0">{{ t('notRated', '未评') }}</button>
          <button v-for="n in 5" :key="n" type="button" class="ov-tagbtn" :class="{ on: editForm.rating === n }" @click="editForm.rating = n">{{ '★'.repeat(n) }}</button>
        </div>
      </div>
      <div class="ov-frow">
        <span class="ov-lb">{{ t('tags', '标签') }}</span>
        <input v-model="editForm.tags" class="b3-text-field ov-input" :placeholder="t('tagsPlaceholder', '用逗号分隔，如：技术, 心理')" />
      </div>
      <div v-if="groups.length" class="ov-frow">
        <span class="ov-lb">{{ t('groups', '分组') }}</span>
        <div class="ov-chips">
          <button type="button" class="ov-tagbtn" :class="{ on: !editForm.groups.length }" @click="editForm.groups = []">{{ t('noGroupOption', '不分组') }}</button>
          <button
            v-for="g in groups"
            :key="g.id"
            type="button"
            class="ov-tagbtn"
            :class="{ on: editForm.groups.includes(g.id) }"
            @click="toggleEditGroup(g.id)"
          >{{ g.name }}</button>
        </div>
      </div>
      <template #footer>
        <span class="ov-muted">{{ t('saveHint', '修改后立即生效') }}</span>
        <span class="ov-sp" />
        <button class="b3-button b3-button--outline" type="button" @click="sheet = null">{{ t('cancel', '取消') }}</button>
        <button class="b3-button b3-button--text" type="button" :disabled="saving" @click="saveEdit">{{ saving ? t('saving', '保存中…') : t('save', '保存') }}</button>
      </template>
    </SheetModal>

    <SheetModal v-if="sheet === 'filter'" :title="t('filterTitle', '筛选')" :subtitle="`${filtered.length} / ${allBooks.length}`" :i18n="props.i18n" @close="sheet = null">
      <div class="ov-frow">
        <span class="ov-lb">{{ t('format', '格式') }}</span>
        <div class="ov-chips">
          <button v-for="f in FORMATS" :key="f.value" type="button" class="ov-tagbtn" :class="{ on: formatFilter.includes(f.value) }" @click="toggleFormat(f.value)">
            {{ f.label }}<em>{{ bookCounts.byFormat[f.value] || 0 }}</em>
          </button>
        </div>
      </div>
      <div class="ov-frow">
        <span class="ov-lb">{{ t('ratingLabel', '评分') }}</span>
        <div class="ov-chips">
          <button v-for="r in RATINGS" :key="r.value" type="button" class="ov-tagbtn" :class="{ on: rating === r.value }" @click="rating = r.value">{{ r.label }}</button>
        </div>
      </div>
      <template #footer>
        <button class="ov-ghost" type="button" @click="resetFilter">{{ t('reset', '重置') }}</button>
        <span class="ov-sp" />
        <button class="b3-button b3-button--text" type="button" @click="sheet = null">{{ t('done', '完成') }}</button>
      </template>
    </SheetModal>

    <SheetModal v-if="sheet === 'ir'" :title="t('irTitle', '渐进阅读')" :subtitle="`${irQueue.length} ${t('bookUnit', '本')} · ${t('irRoamedToday', '今日已漫游')} ${irTodayCount} · ${t('irDueNow', '待漫游')} ${irDueCount}`" size="md" :i18n="props.i18n" @close="sheet = null">
      <div class="ov-ir-head">
        <div class="ov-seg">
          <button type="button" :class="{ on: irMode === 'roam' }" @click="irMode = 'roam'">
            <MotionIcon icon="dices" />{{ t('irModeRoam', '漫游模式') }}
          </button>
          <button type="button" :class="{ on: irMode === 'priority' }" @click="irMode = 'priority'">
            <MotionIcon icon="target" />{{ t('irModePriority', '攻坚模式') }}
          </button>
        </div>
        <span class="ov-sp" />
        <button class="ov-primary" type="button" :disabled="!irQueue.length" @click="startRoam">
          <MotionIcon icon="dices" />{{ t('irStart', '开始漫游') }}
        </button>
      </div>
      <div v-if="irQueue.length" class="ov-ir-list">
        <div v-for="b in irQueue" :key="b.url" class="ov-ir-item">
          <div class="ov-ir-info" @click="openInIR(b)">
            <div class="ov-ir-title" :title="b.title">{{ b.title }}</div>
            <div class="ov-ir-meta">
              <span>{{ Math.round(b.progress || 0) }}%</span>
              <span>·</span>
              <span :class="{ 'ov-ir-due': (b.ir?.nextReviewAt || 0) <= Date.now() }">{{ irDueText(b) }}</span>
              <span>·</span>
              <span>{{ t('irPriority', '优先级') }} {{ b.ir?.priority ?? 50 }}</span>
            </div>
          </div>
          <input
            type="range"
            min="1"
            max="100"
            class="b3-slider ov-ir-slider"
            :value="b.ir?.priority ?? 50"
            :title="t('irPriority', '优先级')"
            @change="setIRPriority(b, Number(($event.target as HTMLInputElement).value))"
          />
          <button type="button" class="ov-iconbtn" :title="t('irRemove', '移出渐进')" @click="toggleBookIR(b)">
            <MotionIcon icon="x" />
          </button>
        </div>
      </div>
      <div v-else class="ov-ir-empty">{{ t('irEmpty', '队列为空，从下方挑选几本书加入渐进阅读吧') }}</div>
      <div v-if="irCandidates.length" class="ov-ir-add">
        <div class="ov-k">{{ t('irQuickAdd', '快速加入队列') }}</div>
        <div class="ov-chips ov-ir-chips">
          <button v-for="b in irCandidates" :key="b.url" type="button" class="ov-tagbtn" @click="toggleBookIR(b)">
            + {{ b.title }}
          </button>
        </div>
      </div>
      <template #footer>
        <span class="ov-muted">{{ irMode === 'roam' ? t('irRoamHint', '按优先级与新鲜度加权抽取，防止冷门好书吃灰') : t('irPriorityHint', '严格按到期与最高优先级顺序推进') }}</span>
        <span class="ov-sp" />
        <button class="b3-button b3-button--outline" type="button" @click="sheet = null">{{ t('close', '关闭') }}</button>
      </template>
    </SheetModal>
  </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Menu, showMessage } from 'siyuan'
import {
  bookInGroup, bookshelfManager, bookshelfSortValue, compareBookshelfValues, FORMAT_OPTIONS, STATUS_OPTIONS, STATUS_MAP,
  type Book, type BookFormat, type GroupConfig,
} from '@/bookshelf/bookshelf'
import { computeReadingSummary, formatBookProgress, getBookCoverUrl, hueOf, matchBookQuery, pad } from '@/bookshelf/shared'
import { guardFeature } from '@/core/license'
import { countIRDue, countIRToday, createDefaultIRState, getIRQueue, normalizeIRState, pickNextIRBook, startIRSession, type IRMode } from '@/core/incrementalReading'
import { addWereadBookToLocal, fetchWereadOverview, getWereadApiKey, getWereadReadUrl, openWereadBook, saveWereadApiKey, searchWereadBooks, wereadBookIdOf } from '@/weread/agent'
import { syncWereadBook, syncWereadBooks } from '@/weread/sync'
const WereadDetail = defineAsyncComponent(() => import('./WereadDetail.vue'))
import View from '@/bookshelf/View.vue'
import ShelfWall, { type ShelfMaterial } from './ShelfWall.vue'
import StatPanel, { type StatsPayload } from './StatPanel.vue'
import SheetModal from './SheetModal.vue'
import ImportPanel from './ImportPanel.vue'
import MotionIcon from '@/components/ui/MotionIcon.vue'
const RssHub = defineAsyncComponent(() => import('@/rss/RssHub.vue'))

const props = defineProps<{ i18n?: any; initialSource?: 'local' | 'weread' | 'rss' }>()
const emit = defineEmits<{ read: [book: Book]; 'open-notes': [] }>()

/** 复用项目 i18n：缺失时回退中文 */
import { t as i18nT } from '@/i18n'
const t = (key: string, fallback: string, params?: Record<string, string | number>) =>
  i18nT(props.i18n?.[`overview_${key}`] ? `overview_${key}` : key, fallback, params, props.i18n)
const toastErr = (prefix: string, e: unknown) => {
  showMessage(`${prefix}：${e instanceof Error ? e.message : String(e)}`, 2200, 'error')
}

type ViewMode = 'shelf' | 'grid' | 'list' | 'compact'
type SortKey = 'read' | 'added' | 'time' | 'rating' | 'name'

const books = ref<Book[]>([])
const wereadBooks = ref<Book[]>([])
const wereadNotebooks = ref<Book[]>([])
const wereadRecommends = ref<Book[]>([])
const wereadSearchBooks = ref<Book[]>([])
const wereadArchives = ref<Array<{ id: string; name: string; count: number }>>([])
const wereadArchive = ref('')
const wereadTab = ref<'shelf' | 'notes' | 'recommend' | 'search'>('shelf')
const wereadConnected = ref(false)
const wereadKeyInput = ref('')
const wereadKeyVisible = ref(false)
const wereadTesting = ref(false)
const wereadSearching = ref(false)
const wereadSyncing = ref(false)
const wereadSyncText = ref('')
const emptyWereadMeta = () => ({
  shelf: 0, albums: 0, archive: 0, notes: 0,
  readTime: 0, readDays: 0, monthTime: 0, weekTime: 0,
  readBooks: 0, finishedBooks: 0,
  categories: [] as Array<{ name: string; books: number; seconds: number }>,
  longest: [] as Array<{ name: string; seconds: number }>,
})
const wereadMeta = ref(emptyWereadMeta())
const readFeatureFlags = () => {
  const s = (window as any).__sireader_settings
  return { weread: s?.enableWeread !== false, rss: s?.enableRss !== false }
}
const enableWeread = ref(readFeatureFlags().weread)
const enableRss = ref(readFeatureFlags().rss)
const sourceFilter = ref<'local' | 'weread' | 'rss'>('local')
const rssUnreadCount = ref(0)
const refreshRssBadge = async () => {
  if (!enableRss.value) { rssUnreadCount.value = 0; return }
  try {
    const { rssStorage } = await import('@/rss/storage')
    const items = await rssStorage.loadAllItems()
    rssUnreadCount.value = items.filter(i => !i.read).length
  } catch { rssUnreadCount.value = 0 }
}
const wereadTabOptions = computed(() => [
  { value: 'shelf' as const, label: t('bookshelf', '书架'), count: wereadBooks.value.length },
  { value: 'notes' as const, label: t('note', '笔记'), count: wereadNotebooks.value.length },
  { value: 'recommend' as const, label: t('wereadTabRecommend', '推荐'), count: wereadRecommends.value.length },
  { value: 'search' as const, label: t('wereadTabStore', '书城'), count: wereadSearchBooks.value.length },
])
const groups = ref<GroupConfig[]>([])
const groupCounts = ref<Record<string, number>>({})
const activeGroup = ref('')
const statOpen = ref(false)
const handleToggleStat = (next: boolean) => {
  if (next && !guardFeature('reader-stats')) return
  statOpen.value = next
}
const keyword = ref('')
const statusFilter = ref<'' | 'reading' | 'unread' | 'finished'>('')
const formatFilter = ref<BookFormat[]>([])
const rating = ref(0)
const sortBy = ref<SortKey>('read')
const reverse = ref(false)
const viewMode = ref<ViewMode>('shelf')
const shelfMaterial = ref<ShelfMaterial>('none')
const setShelfMaterial = (m: ShelfMaterial) => { shelfMaterial.value = m }
const sheet = ref<null | 'filter' | 'detail' | 'edit' | 'ir' | 'weread-key'>(null)
const irMode = ref<IRMode>('roam')
const panelOpen = ref(false)
const detailBook = ref<Book | null>(null)
const editBook = ref<Book | null>(null)
const saving = ref(false)
const editForm = ref({ title: '', author: '', cover: '', tags: '', groups: [] as string[], rating: 0, status: 'unread' as 'unread' | 'reading' | 'finished' })
const focused = ref<Book | null>(null)
const rootRef = ref<HTMLElement>()
const isFullscreen = ref(false)
const syncFullscreen = () => { isFullscreen.value = document.fullscreenElement === rootRef.value }
const toggleFullscreen = () => { (document.fullscreenElement ? document.exitFullscreen() : rootRef.value?.requestFullscreen?.())?.catch?.(() => {}) }
const viewWidth = ref(0)
const dailyTarget = ref(30)
const selected = ref<string[]>([])
const batchOn = ref(false)
const dragging = ref(false)
const groupDialog = ref<null | { mode: 'create' | 'rename'; id: string; name: string }>(null)

/** 界面状态存到插件设置（与侧栏书架同一套存储，随思源数据同步）；搜索词、批量模式、统计抽屉等临时状态不落盘 */
const UI_KEY = 'overview_ui'
const uiRefs = { viewMode, sortBy, reverse, statusFilter, formatFilter, rating, sourceFilter, activeGroup, wereadTab, wereadArchive, shelfMaterial, irMode }
let uiTimer = 0
const loadUi = async () => {
  const state: any = await bookshelfManager.getSetting(UI_KEY, null)
  if (!state) return
  for (const [key, stateRef] of Object.entries(uiRefs)) {
    if (state[key] !== undefined) (stateRef as any).value = state[key]
  }
  if (wereadTab.value === 'search') wereadTab.value = 'shelf'
}
const saveUi = () => {
  window.clearTimeout(uiTimer)
  uiTimer = window.setTimeout(() => {
    void bookshelfManager.saveSetting(UI_KEY, Object.fromEntries(Object.entries(uiRefs).map(([key, stateRef]) => [key, (stateRef as any).value])))
  }, 300)
}
watch(Object.values(uiRefs), saveUi, { deep: true })

const stats = ref<StatsPayload>({ total: 0, byStatus: { unread: 0, reading: 0, finished: 0 }, byFormat: {}, byRating: {} })
const daily = ref<Record<string, { total: number; books: Array<{ url: string; duration: number }> }>>({})
const todaySeconds = ref(0)
const totalSeconds = ref(0)

const STATUS_LIST = STATUS_OPTIONS.map(([value, label]) => ({ value, label: STATUS_MAP[value] || label }))
const FORMATS: Array<{ value: BookFormat; label: string }> = FORMAT_OPTIONS.map(value => ({ value, label: value.toUpperCase() }))
const RATINGS = computed(() => [
  { value: 0, label: t('ratingAny', '不限') },
  { value: 3, label: t('rating3', '3 星以上') },
  { value: 4, label: t('rating4', '4 星以上') },
  { value: 5, label: t('rating5', '5 星') },
])
const VIEWS = computed<Array<{ value: ViewMode; label: string; icon: string }>>(() => [
  { value: 'shelf', label: t('viewShelf', '书脊'), icon: 'library' },
  { value: 'grid', label: t('viewGrid', '网格'), icon: 'layout-grid' },
  { value: 'list', label: t('viewList', '列表'), icon: 'list' },
  { value: 'compact', label: t('viewCompact', '紧凑'), icon: 'rows-3' },
])
const TARGETS = [15, 30, 60, 90]

/* ---------- 数据 ---------- */

let wereadLoaded = false
const clearWereadState = () => {
  wereadLoaded = false
  wereadConnected.value = false
  wereadBooks.value = []
  wereadNotebooks.value = []
  wereadRecommends.value = []
  wereadSearchBooks.value = []
  wereadArchives.value = []
  wereadArchive.value = ''
  wereadMeta.value = emptyWereadMeta()
  if (sourceFilter.value === 'weread') sourceFilter.value = 'local'
  if (sheet.value === 'weread-key') sheet.value = null
}
const loadWeread = async (force = false) => {
  if (!enableWeread.value) return
  if (wereadLoaded && !force) return
  try {
    const res = await fetchWereadOverview()
    wereadConnected.value = !!res
    if (!res) return
    wereadLoaded = true
    wereadBooks.value = res.books as Book[]
    wereadNotebooks.value = res.notebooks as Book[]
    wereadRecommends.value = res.recommends as Book[]
    wereadArchives.value = res.archives
    if (wereadArchive.value && !res.archives.some(a => a.id === wereadArchive.value)) wereadArchive.value = ''
    wereadMeta.value = res.meta
  } catch (e) {
    console.warn('[overview] weread unavailable', e)
  }
}

const openWereadKeySheet = async () => {
  wereadKeyInput.value = await getWereadApiKey()
  wereadKeyVisible.value = false
  sheet.value = 'weread-key'
}
const copyWereadKey = async () => {
  if (!wereadKeyInput.value) return
  try { await navigator.clipboard.writeText(wereadKeyInput.value); showMessage(t('wereadApiKeyCopied', 'API Key 已复制'), 1400, 'info') }
  catch { showMessage(t('copyFailed', '复制失败'), 1800, 'error') }
}
const openWereadKeyHelp = () => {
  window.dispatchEvent(new CustomEvent('sireader:open-online-reader', { detail: { title: t('wereadApiKeyTitle', '微信读书 API Key'), url: 'https://weread.qq.com/r/weread-skills' } }))
}
const saveWereadKey = async () => {
  wereadTesting.value = true
  try {
    await saveWereadApiKey(wereadKeyInput.value)
    wereadConnected.value = true
    sheet.value = null
    showMessage(t('wereadConnectedSuccess', '测试通过，微信读书已连接'), 2000, 'info')
    await loadWeread(true)
  } catch (e: any) {
    showMessage(e?.message || t('connectFailed', '连接失败'), 3000, 'error')
  } finally {
    wereadTesting.value = false
  }
}
const runWereadSearch = async () => {
  if (!keyword.value.trim()) return
  wereadTab.value = 'search'
  wereadSearching.value = true
  try {
    wereadSearchBooks.value = await searchWereadBooks(keyword.value) as Book[]
  } catch (e: any) {
    showMessage(e?.message || t('searchFailed', '搜索失败'), 2500, 'error')
  } finally {
    wereadSearching.value = false
  }
}
const syncWereadShelf = async () => {
  const key = await getWereadApiKey()
  if (!key) return openWereadKeySheet()
  const targets = sorted.value.length ? sorted.value : wereadBooks.value
  if (!targets.length) return showMessage(t('wereadNoBooksToSync', '当前没有可同步的微信书籍'), 2000, 'info')
  wereadSyncing.value = true
  try {
    const res = await syncWereadBooks(targets, key, { ...((window as any).__sireader_settings || {}) }, undefined, (done, total) => {
      wereadSyncText.value = done < total ? `${t('syncing', '同步')} ${done + 1}/${total}` : ''
    })
    const failed = res.filter(x => !x.ok).length
    const skipped = res.filter(x => x.ok && x.skipped).length
    const updated = res.length - failed - skipped
    const msg = failed
      ? t('wereadSyncSummaryFailed', '同步完成：更新 {updated}，跳过 {skipped}，失败 {failed}', { updated, skipped, failed })
      : skipped
        ? t('wereadSyncSummarySkipped', '同步完成：更新 {updated} 本，跳过未变更 {skipped} 本', { updated, skipped })
        : t('wereadSyncSummaryOk', '同步完成：更新 {updated} 本', { updated })
    showMessage(msg, 3000, failed ? 'error' : 'info')
  } finally {
    wereadSyncText.value = ''
    wereadSyncing.value = false
  }
}
const addWereadToLocal = async (book: Book) => {
  try {
    await addWereadBookToLocal(book, book.progress)
    showMessage(t('addedToLocalShelf', '《{title}》已加入本地书架', { title: book.title }), 2000, 'info')
  } catch (e: any) { showMessage(e?.message || t('addFailed', '添加失败'), 2500, 'error') }
}
const syncOneWereadBook = async (book: Book) => {
  const key = await getWereadApiKey()
  if (!key) return openWereadKeySheet()
  try {
    const res = await syncWereadBook(book, key, { ...((window as any).__sireader_settings || {}) }, undefined, { force: true })
    showMessage(t('syncedTitle', '已同步：{title}', { title: res.title }), 2200, 'info')
  } catch (e: any) { showMessage(t('syncFailedReason', '同步失败：{reason}', { reason: e?.message || t('unknownError', '未知错误') }), 3000, 'error') }
}

let loadSeq = 0
const load = async (withWeread = false) => {
  const seq = ++loadSeq
  const list = await bookshelfManager.getBooks()
  const year = new Date().getFullYear()
  const [nextStats, today, savedStats, nextDaily, target, display] = await Promise.all([
    bookshelfManager.getStats(list),
    bookshelfManager.getTodayReading(),
    bookshelfManager.getSetting('reader_stats', { readingTime: 0 }),
    bookshelfManager.getDailyReading(year),
    bookshelfManager.getSetting('overview_daily_target', 30),
    bookshelfManager.getGroupDisplayState(),
  ])
  if (seq !== loadSeq) return
  books.value = list
  stats.value = nextStats
  todaySeconds.value = today
  totalSeconds.value = Number(savedStats?.readingTime || 0)
  daily.value = nextDaily
  dailyTarget.value = Number(target) || 30
  groups.value = display.groups || []
  groupCounts.value = display.counts || {}
  if (enableWeread.value && (withWeread || !wereadLoaded)) void loadWeread(withWeread)
  if (activeGroup.value && !groups.value.some(g => g.id === activeGroup.value)) activeGroup.value = ''
  if (selected.value.length) {
    const urlSet = new Set(list.map(b => b.url))
    selected.value = selected.value.filter(u => urlSet.has(u))
  }
}

const reload = async () => {
  await load(true)
  showMessage(t('refreshed', '书架已刷新'), 1600, 'info')
}

/* ---------- 汇总 ---------- */

const summary = computed(() => computeReadingSummary(daily.value))
const monthLabel = computed(() => `${new Date().getMonth() + 1}${t('monthUnit', '月')}`)
const monthText = computed(() => {
  const m = Math.floor(summary.value.monthSeconds / 60)
  return m >= 60 ? `${Math.floor(m / 60)} ${t('hourUnit', '小时')}` : `${m} ${t('minuteUnit', '分钟')}`
})
const topBooks = computed(() => [...books.value].filter(b => (b.time || 0) > 0).sort((a, b) => (b.time || 0) - (a.time || 0)).slice(0, 5))

const percent = computed(() => Math.max(0, Math.min(100, (todaySeconds.value / Math.max(60, dailyTarget.value * 60)) * 100)))
const ring = computed(() => {
  const p = percent.value
  return `conic-gradient(var(--b3-theme-primary) 0 ${p}%, var(--ov-track) ${p}% 100%)`
})
const fmt = (sec: number) => {
  const m = Math.floor(sec / 60)
  return m < 60 ? `${m} ${t('minuteUnit', '分钟')}` : `${Math.floor(m / 60)} ${t('hourUnit', '小时')} ${m % 60}`
}
const todayText = computed(() => fmt(todaySeconds.value))
const weekText = computed(() => {
  const m = Math.floor(summary.value.weekSeconds / 60)
  return m >= 60 ? `${Math.floor(m / 60)}h${m % 60}m` : `${m}m`
})
const avgText = computed(() => fmt(summary.value.avgSeconds))
const restText = computed(() => `${Math.ceil(Math.max(0, dailyTarget.value * 60 - todaySeconds.value) / 60)} ${t('minuteUnit', '分钟')}`)

/* ---------- 分组 ---------- */

const currentGroup = computed(() => groups.value.find(g => g.id === activeGroup.value) || null)
const activeGroupName = computed(() => {
  if (sourceFilter.value === 'weread') {
    if (wereadTab.value === 'shelf' && wereadArchive.value) {
      return wereadArchives.value.find(a => a.id === wereadArchive.value)?.name || t('weread', '微信读书')
    }
    const label = wereadTabOptions.value.find(x => x.value === wereadTab.value)?.label || t('bookshelf', '书架')
    return `${t('weread', '微信读书')} · ${label}`
  }
  return currentGroup.value?.name || t('allBooks', '全部书籍')
})

const openCreateGroup = () => {
  if (!guardFeature('folder-group')) return
  groupDialog.value = { mode: 'create', id: '', name: `${t('newGroup', '新建分组')} ${groups.value.length + 1}` }
}
const openRenameGroup = (g: GroupConfig) => {
  groupDialog.value = { mode: 'rename', id: g.id, name: g.name }
}

const saveGroupDialog = async () => {
  const d = groupDialog.value
  if (!d) return
  const name = d.name.trim()
  if (!name) return
  try {
    if (d.mode === 'create') await bookshelfManager.createGroup(name)
    else {
      const g = groups.value.find(x => x.id === d.id)
      if (g) await bookshelfManager.upsertGroup({ ...g, name })
    }
    groupDialog.value = null
    await load()
    showMessage(d.mode === 'create' ? `${t('created', '已创建')}「${name}」` : t('renamed', '已重命名'), 1500, 'info')
  } catch (e) {
    toastErr(t('createFailed', '创建失败'), e)
  }
}

const removeGroup = async (g: GroupConfig) => {
  try {
    await bookshelfManager.deleteGroup(g.id)
    if (activeGroup.value === g.id) activeGroup.value = ''
    await load()
    showMessage(`${t('deleted', '已删除')}「${g.name}」`, 1500, 'info')
  } catch (e) {
    toastErr(t('deleteFailed', '删除失败'), e)
  }
}

const showGroupMenu = (g: GroupConfig, e: MouseEvent) => {
  e.preventDefault?.()
  try {
    const menu = new Menu('ov-group-menu')
    menu.addItem({ icon: 'iconEdit', label: t('rename', '重命名'), click: () => openRenameGroup(g) })
    menu.addItem({ icon: 'iconTrashcan', label: t('deleteGroup', '删除分组'), click: () => removeGroup(g) })
    menu.open({ x: e.clientX, y: e.clientY })
  } catch (err) {
    toastErr(t('menuFailed', '菜单打开失败'), err)
  }
}

/* ---------- 过滤排序 ---------- */

const allBooks = computed(() => {
  if (sourceFilter.value !== 'weread') return books.value
  if (wereadTab.value === 'notes') return wereadNotebooks.value
  if (wereadTab.value === 'recommend') return wereadRecommends.value
  if (wereadTab.value === 'search') return wereadSearchBooks.value
  return wereadBooks.value
})
const filterCount = computed(() => formatFilter.value.length + (rating.value ? 1 : 0))

const toggleFormat = (value: BookFormat) => {
  const i = formatFilter.value.indexOf(value)
  if (i >= 0) formatFilter.value.splice(i, 1)
  else formatFilter.value.push(value)
}
const resetFilter = () => {
  formatFilter.value = []
  rating.value = 0
}

const filtered = computed(() => {
  if (sourceFilter.value === 'weread') {
    return allBooks.value.filter(b => {
      if (wereadTab.value === 'shelf' && wereadArchive.value && !(b.groups || []).includes(wereadArchive.value)) return false
      if (wereadTab.value !== 'search' && keyword.value && !matchBookQuery(b, keyword.value, [])) return false
      return true
    })
  }
  const group = currentGroup.value
  return allBooks.value.filter(b => {
    if (group && !bookInGroup(b, group)) return false
    if (statusFilter.value && b.status !== statusFilter.value) return false
    if (formatFilter.value.length && !formatFilter.value.includes(b.format as BookFormat)) return false
    if (rating.value && (b.rating || 0) < rating.value) return false
    return matchBookQuery(b, keyword.value, groups.value)
  })
})

const SORT_FIELD: Record<SortKey, string> = { read: 'time', added: 'added', time: 'readTime', rating: 'rating', name: 'name' }
const sorted = computed(() => {
  const field = SORT_FIELD[sortBy.value]
  return [...filtered.value].sort((a, b) =>
    compareBookshelfValues(bookshelfSortValue(a, field), bookshelfSortValue(b, field), field, reverse.value),
  )
})

const sorts = computed<Array<{ value: SortKey; label: string }>>(() => [
  { value: 'read', label: t('sortRecentRead', '最近阅读') },
  { value: 'added', label: t('sortRecentAdd', '最近添加') },
  { value: 'time', label: t('sortTime', '阅读时长') },
  { value: 'rating', label: t('sortRating', '评分') },
  { value: 'name', label: t('sortName', '书名') },
])
const sortLabel = computed(() => sorts.value.find(s => s.value === sortBy.value)?.label || '')

const bookCounts = computed(() => {
  const byStatus: Record<string, number> = { reading: 0, unread: 0, finished: 0 }
  const byFormat: Record<string, number> = {}
  for (const b of allBooks.value) {
    const st = b.status || 'unread'
    byStatus[st] = (byStatus[st] || 0) + 1
    if (b.format) byFormat[b.format] = (byFormat[b.format] || 0) + 1
  }
  return { byStatus, byFormat }
})

const statusOptions = computed(() => {
  const counts = bookCounts.value.byStatus
  return [
    { value: '' as const, label: t('all', '全部'), count: allBooks.value.length },
    { value: 'reading' as const, label: t('reading', '在读'), count: counts.reading || 0 },
    { value: 'unread' as const, label: t('unread', '未读'), count: counts.unread || 0 },
    { value: 'finished' as const, label: t('finished', '读完'), count: counts.finished || 0 },
  ]
})

const rowHeight = computed(() => {
  const w = viewWidth.value
  if (w >= 1360) return 360
  if (w >= 1120) return 336
  if (w >= 900) return 312
  if (w >= 720) return 288
  return 250
})

/* ---------- 视图 ---------- */

const EMPTY_GROUP_COVERS = () => [] as string[]
const statusMap = computed<Record<string, string>>(() => ({ unread: t('unread', '未读'), reading: t('reading', '在读'), finished: t('finished', '读完') }))
const listProps = computed(() => ({
  items: sorted.value.map(b => ({ type: 'book' as const, data: b })),
  mode: viewMode.value === 'grid' ? 'grid' : viewMode.value === 'list' ? 'list' : 'compact',
  gridStyle: { gridTemplateColumns: 'repeat(auto-fill, minmax(112px, 1fr))' },
  statusMap: statusMap.value,
  getCoverUrl: getBookCoverUrl,
  getGroupCoverUrls: EMPTY_GROUP_COVERS,
  getProgress: formatBookProgress,
  i18n: props.i18n,
  dragEnabled: false,
}))

/* ---------- 焦点与选择 ---------- */

const displayBook = computed(() => focused.value || sorted.value[0] || null)
const displayCover = computed(() => (displayBook.value ? getBookCoverUrl(displayBook.value) : ''))
const currentIndex = computed(() => sorted.value.findIndex(b => b.url === focused.value?.url))
const focusedCode = computed(() => String((currentIndex.value < 0 ? 0 : currentIndex.value) + 1).padStart(2, '0'))

const step = (dir: number) => {
  const list = sorted.value
  if (!list.length) return
  const idx = currentIndex.value < 0 ? 0 : currentIndex.value
  focused.value = list[(idx + dir + list.length) % list.length]
}

const toggleBatch = () => {
  if (!batchOn.value && !guardFeature('batch-operation')) return
  batchOn.value = !batchOn.value
  if (!batchOn.value) selected.value = []
}

const toggleSelect = (book: Book) => {
  const i = selected.value.indexOf(book.url)
  if (i >= 0) selected.value.splice(i, 1)
  else selected.value.push(book.url)
}

const selectAll = () => { selected.value = sorted.value.map(b => b.url) }

const onBookOpen = (book: Book, e?: MouseEvent) => {
  if (batchOn.value || (e && (e.ctrlKey || e.metaKey || e.shiftKey))) {
    if (!batchOn.value && !guardFeature('batch-operation')) return
    toggleSelect(book)
    return
  }
  openBook(book)
}

const openBook = async (book: Book) => {
  if (!book?.url) return
  if (book.url.startsWith('weread://')) {
    const ok = await openWereadBook(book)
    if (!ok) window.dispatchEvent(new CustomEvent('sireader:open-weread'))
    return
  }
  let target = book
  try {
    const real = await bookshelfManager.getBook(book.url)
    if (!real) {
      showMessage(t('bookMissing', '这本书已不在书架里，刷新后再试'), 2200, 'error')
      void load()
      return
    }
    target = real
  } catch { /* 查询失败时按原对象继续 */ }
  emit('read', target)
}

const pickSort = (value: SortKey) => {
  if (sortBy.value === value) reverse.value = !reverse.value
  else { sortBy.value = value; reverse.value = false }
}

watch(sorted, list => {
  if (!list.length) { focused.value = null; return }
  if (!focused.value || !list.some(b => b.url === focused.value!.url)) focused.value = list[0]
}, { immediate: true })

/* ---------- 右键与批量 ---------- */

let activeMenu: any = null

const patchBook = async (book: Book, patch: any) => {
  try {
    await bookshelfManager.applyBookPatch(book.url, patch, false)
    await load()
  } catch (e) {
    toastErr(t('updateFailed', '操作失败'), e)
  }
}

const bulkPatch = async (patch: any) => {
  const urls = [...selected.value]
  if (!urls.length) return
  let ok = 0
  for (const url of urls) {
    try {
      await bookshelfManager.applyBookPatch(url, patch, false)
      ok++
    } catch { /* 跳过失败项 */ }
  }
  selected.value = []
  await load()
  if (ok) showMessage(`${t('updated', '已更新')} ${ok}`, 1500, 'info')
}

const onBulkGroup = (e: Event) => {
  const el = e.target as HTMLSelectElement
  if (!el.value) return
  void bulkPatch({ groups: { add: [el.value] } })
  el.value = ''
}

const removeBook = async (book: Book) => {
  try {
    await bookshelfManager.removeBook(book.url)
    await load()
    showMessage(t('deleted', '已删除'), 1500, 'info')
  } catch (e) {
    toastErr(t('deleteFailed', '删除失败'), e)
  }
}

const bulkToggleIR = async (enabled: boolean) => {
  const urls = [...selected.value]
  if (!urls.length) return
  for (const url of urls) {
    const b = books.value.find(x => x.url === url)
    if (!b || b.status === 'finished') continue
    const next = enabled ? (normalizeIRState(b.ir) || createDefaultIRState()) : { ...(b.ir || createDefaultIRState()), enabled: false }
    await bookshelfManager.updateBook(url, { ir: next }).catch(() => {})
  }
  selected.value = []
  await load()
  showMessage(enabled ? t('irAdded', '已加入渐进阅读') : t('irRemoved', '已移出渐进阅读'), 1500, 'info')
}

const irQueue = computed(() =>
  getIRQueue(books.value).sort((a, b) => (b.ir?.priority ?? 50) - (a.ir?.priority ?? 50)),
)
const irDueCount = computed(() => countIRDue(books.value))
const irTodayCount = computed(() => countIRToday(books.value))
const irCandidates = computed(() =>
  books.value.filter(b => !b.ir?.enabled && b.status !== 'finished').slice(0, 12),
)

const irDueText = (book: Book) => {
  const next = book.ir?.nextReviewAt || 0
  const diff = Math.ceil((next - Date.now()) / 86_400_000)
  return diff <= 0 ? t('irDueNow', '待漫游') : t('irDueInDays', '{days} 天后', { days: diff })
}

const toggleBookIR = async (book: Book) => {
  try {
    const enabled = !book.ir?.enabled
    const next = enabled ? createDefaultIRState(book.ir?.priority ?? 50) : { ...(book.ir || createDefaultIRState()), enabled: false }
    await bookshelfManager.updateBook(book.url, { ir: next })
    await load()
    if (detailBook.value?.url === book.url) detailBook.value = books.value.find(b => b.url === book.url) || detailBook.value
    showMessage(enabled ? t('irAdded', '已加入渐进阅读') : t('irRemoved', '已移出渐进阅读'), 1400, 'info')
  } catch (e) {
    toastErr(t('updateFailed', '操作失败'), e)
  }
}

const setIRPriority = async (book: Book, priority: number) => {
  const base = normalizeIRState(book.ir) || createDefaultIRState(priority)
  await bookshelfManager.updateBook(book.url, { ir: { ...base, priority } }).catch(() => {})
  await load()
}

const openInIR = (book: Book) => {
  startIRSession(book.url, irMode.value)
  sheet.value = null
  void openBook(book)
}

const startRoam = () => {
  const next = pickNextIRBook(books.value, { mode: irMode.value })
  if (!next) return showMessage(t('irEmpty', '渐进阅读队列为空'), 1600, 'info')
  openInIR(next)
}

const bulkRemove = async () => {
  const urls = [...selected.value]
  if (!urls.length) return
  try {
    await bookshelfManager.removeBooks(urls)
    selected.value = []
    await load()
    showMessage(`${t('deleted', '已删除')} ${urls.length}`, 1500, 'info')
  } catch (e) {
    toastErr(t('deleteFailed', '删除失败'), e)
  }
}

const copyLink = async (book: Book) => {
  try {
    await navigator.clipboard.writeText(book.url)
    showMessage(t('linkCopied', '链接已复制'), 1400, 'info')
  } catch {
    showMessage(t('copyFailed', '复制失败'), 1800, 'error')
  }
}

const revealFile = (book: Book) => {
  const path = String(book.path || '')
  if (!path) return
  window.open(`siyuan://api/file/reveal?path=${encodeURIComponent(path)}`, '_blank')
}

/** 右键：优先原组件菜单，否则本地菜单 */
const showMenu = (book: Book, e: MouseEvent) => {
  e.preventDefault?.()
  const ev = new CustomEvent('sireader:open-book-menu', {
    detail: { url: book.url, x: e.clientX, y: e.clientY },
    cancelable: true,
  })
  window.dispatchEvent(ev)
  if (!ev.defaultPrevented) buildLocalMenu(book, e)
}

const buildLocalMenu = (book: Book, e: MouseEvent) => {
  try { activeMenu?.close?.() } catch { /* 忽略 */ }
  try {
    const menu = new Menu('ov-book-menu')
    if (book.url.startsWith('weread://')) {
      menu.addItem({ icon: 'iconRead', label: t('openRead', '打开阅读'), click: () => openBook(book) })
      menu.addItem({ icon: 'iconInfo', label: t('wereadDetailMenu', '详情（目录 / 划线 / 想法）'), click: () => openDetail(book) })
      menu.addSeparator()
      menu.addItem({ icon: 'iconDownload', label: t('wereadSyncToSiyuan', '同步到思源'), click: () => syncOneWereadBook(book) })
      menu.addItem({ icon: 'iconAdd', label: t('addToLocalShelfBtn', '加入本地书架'), click: () => addWereadToLocal(book) })
      menu.addItem({ icon: 'iconCopy', label: t('copyLink', '复制链接'), click: () => copyLink({ ...book, url: getWereadReadUrl(wereadBookIdOf(book)) || book.url }) })
      menu.open({ x: e.clientX, y: e.clientY })
      activeMenu = menu
      return
    }
    menu.addItem({ icon: 'iconRead', label: t('openRead', '打开阅读'), click: () => openBook(book) })
    menu.addItem({ icon: 'iconInfo', label: t('detailTitle', '书籍详情'), click: () => openDetail(book) })
    menu.addItem({ icon: 'iconCopy', label: t('copyLink', '复制链接'), click: () => copyLink(book) })
    if (book.path) menu.addItem({ icon: 'iconFolder', label: t('revealLocation', '打开数据所在位置'), click: () => revealFile(book) })
    menu.addItem({ icon: 'iconEdit', label: t('editTitle', '编辑书籍'), click: () => openEdit(book) })
    if (!book.url.startsWith('weread://') && book.status !== 'finished') {
      menu.addItem({ icon: 'lucide-dices', label: book.ir?.enabled ? t('irRemove', '移出漫游') : t('irAdd', '加入漫游'), click: () => toggleBookIR(book) })
    }
    menu.addItem({ icon: 'iconCheck', label: t('addToBatch', '加入批量选择'), click: () => { batchOn.value = true; toggleSelect(book) } })
    menu.addSeparator()
    menu.addItem({ icon: 'iconUncheck', label: t('markUnread', '标为未读'), click: () => patchBook(book, { status: 'unread', progress: 0 }) })
    menu.addItem({ icon: 'iconEye', label: t('markReading', '标为在读'), click: () => patchBook(book, { status: 'reading' }) })
    menu.addItem({ icon: 'iconCheck', label: t('markFinished', '标为读完'), click: () => patchBook(book, { status: 'finished' }) })
    menu.addSeparator()
    menu.addItem({
      icon: 'iconStar',
      label: t('ratingLabel', '评分'),
      submenu: [
        ...[5, 4, 3, 2, 1].map(n => ({ label: '★'.repeat(n), click: () => patchBook(book, { rating: n }) })),
        { label: t('clearRating', '清除评分'), click: () => patchBook(book, { rating: 0 }) },
      ],
    })
    if (groups.value.length) {
      menu.addItem({
        icon: 'iconFiles',
        label: t('moveToGroup', '移动到分组'),
        submenu: [
          { label: t('removeFromGroup', '移出分组'), click: () => patchBook(book, { groups: { remove: book.groups || [] } }) },
          { type: 'separator' },
          ...groups.value.map(g => ({ icon: 'iconFolder', label: g.name, click: () => patchBook(book, { groups: { add: [g.id] } }) })),
        ],
      })
    }
    menu.addSeparator()
    menu.addItem({ icon: 'iconTrashcan', label: t('removeFromShelf', '从书架删除'), click: () => removeBook(book) })
    menu.open({ x: e.clientX, y: e.clientY })
    activeMenu = menu
  } catch (err) {
    toastErr(t('menuFailed', '菜单打开失败'), err)
  }
}

/* ---------- 展示 ---------- */

const statusText = (status: string) => statusMap.value[status] || statusMap.value.unread
const statusClass = (status: string) => status === 'reading' ? 'is-reading' : status === 'finished' ? 'is-done' : ''
const authorOf = (book: Book) => {
  const a = String(book.author || '').trim()
  return a && !['未知作者', 'Unknown Author', '未知', '-'].includes(a) ? a : ''
}
const progressColor = (book: Book) => book.status === 'finished' ? 'var(--ov-ok)' : book.status === 'unread' ? '#d7dee9' : 'var(--b3-theme-primary)'

const coverGradient = (book: Book) => {
  const hue = hueOf(book.title)
  return `linear-gradient(150deg, hsl(${hue} 44% 60%), hsl(${hue} 38% 44%) 55%, hsl(${hue} 42% 29%))`
}
const sizeText = (bytes: number) => {
  if (!bytes) return '-'
  const mb = bytes / 1048576
  return mb >= 1 ? mb.toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB'
}
const dateText = (ts: number) => {
  if (!ts) return '-'
  const d = new Date(ts)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

const openDetail = (book: Book | null) => {
  if (!book) return
  detailBook.value = book
  sheet.value = 'detail'
}

const openEdit = (book: Book | null) => {
  if (!book) return
  if (!guardFeature('book-edit')) return
  editBook.value = book
  editForm.value = {
    title: book.title || '',
    author: book.author || '',
    cover: book.cover || '',
    tags: (book.tags || []).join(', '),
    groups: [...(book.groups || [])],
    rating: book.rating || 0,
    status: (book.status as 'unread' | 'reading' | 'finished') || 'unread',
  }
  sheet.value = 'edit'
}

const toggleEditGroup = (id: string) => {
  const i = editForm.value.groups.indexOf(id)
  if (i >= 0) editForm.value.groups.splice(i, 1)
  else editForm.value.groups.push(id)
}

const saveEdit = async () => {
  if (!editBook.value || saving.value) return
  saving.value = true
  try {
    await bookshelfManager.updateBookInfo(editBook.value.url, {
      title: editForm.value.title.trim() || editBook.value.title,
      author: editForm.value.author.trim(),
      cover: editForm.value.cover.trim(),
      tags: editForm.value.tags,
      rating: editForm.value.rating,
      status: editForm.value.status,
      groups: [...editForm.value.groups],
    })
    sheet.value = null
    await load()
    showMessage(t('saved', '已保存'), 1400, 'info')
  } catch (e) {
    toastErr(t('saveFailed', '保存失败'), e)
  } finally {
    saving.value = false
  }
}

const setTarget = async (minutes: number) => {
  dailyTarget.value = minutes
  await bookshelfManager.saveSetting('overview_daily_target', minutes)
}

const onImported = async () => {
  panelOpen.value = false
  await load()
}

let dragDepth = 0
const onDragEnter = () => { dragDepth++; dragging.value = true }
const onDragLeave = () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) dragging.value = false }
const onDrop = async (e: DragEvent) => {
  dragDepth = 0
  dragging.value = false
  const files = Array.from(e.dataTransfer?.files || []).filter(f => /\.(epub|pdf|mobi|azw3|azw|fb2|cbz|txt)$/i.test(f.name))
  if (!files.length) return
  let ok = 0
  for (const f of files) {
    try {
      await bookshelfManager.addLocalBook(f)
      ok++
    } catch (err) {
      console.warn('[overview] drop import failed', f.name, err)
    }
  }
  await load()
  if (ok) showMessage(`${t('imported', '已导入')} ${ok}`, 1600, 'info')
}

/* ---------- 生命周期 ---------- */

let timer = 0
let observer: ResizeObserver | null = null
let visibility: IntersectionObserver | null = null
let visible = true
let reloadPending = false
/** 隐藏页签只登记待刷新，回到可见再一次性 load，避免后台空转上千次记录读取 */
const scheduleReload = () => {
  window.clearTimeout(timer)
  timer = window.setTimeout(() => {
    if (!visible) { reloadPending = true; return }
    void load()
  }, 300)
}

const resolveAllowedSource = (next?: string): 'local' | 'weread' | 'rss' =>
  next === 'weread' && enableWeread.value ? 'weread' : next === 'rss' && enableRss.value ? 'rss' : 'local'
const onOverviewSource = (e: Event) => {
  const next = (e as CustomEvent).detail
  if (next === 'local' || next === 'weread' || next === 'rss') sourceFilter.value = resolveAllowedSource(next)
}
const onWereadUpdated = () => { if (enableWeread.value) void loadWeread(true) }
const onSettingsUpdated = () => {
  const next = readFeatureFlags()
  const prevWeread = enableWeread.value, prevRss = enableRss.value
  enableWeread.value = next.weread
  enableRss.value = next.rss
  if (prevWeread && !next.weread) clearWereadState()
  else if (!prevWeread && next.weread) void loadWeread(true)
  if (prevRss && !next.rss) { rssUnreadCount.value = 0; if (sourceFilter.value === 'rss') sourceFilter.value = 'local' }
  else if (!prevRss && next.rss) void refreshRssBadge()
}

onMounted(async () => {
  const savedSettings = (window as any).__sireader_settings || await bookshelfManager.getSetting('reader_settings').catch(() => null)
  enableWeread.value = savedSettings?.enableWeread !== false
  enableRss.value = savedSettings?.enableRss !== false
  await loadUi()
  sourceFilter.value = resolveAllowedSource(props.initialSource || sourceFilter.value)
  void load()
  if (enableRss.value) void refreshRssBadge()
  if (rootRef.value) {
    visibility = new IntersectionObserver(([entry]) => {
      visible = !!entry?.isIntersecting
      if (visible && reloadPending) { reloadPending = false; void load() }
    })
    visibility.observe(rootRef.value)
    viewWidth.value = rootRef.value.clientWidth
    observer = new ResizeObserver(() => {
      if (rootRef.value) viewWidth.value = rootRef.value.clientWidth
    })
    observer.observe(rootRef.value)
  }
  window.addEventListener('sireader:bookshelf-updated', scheduleReload)
  window.addEventListener('sireader:rss-updated', refreshRssBadge)
  window.addEventListener('sireader:storage-changed', scheduleReload)
  window.addEventListener('sireader:marks-updated', scheduleReload)
  window.addEventListener('sireader:overview-source', onOverviewSource)
  window.addEventListener('sireader:weread-updated', onWereadUpdated)
  window.addEventListener('sireaderSettingsUpdated', onSettingsUpdated)
  document.addEventListener('fullscreenchange', syncFullscreen)
})

onBeforeUnmount(() => {
  window.clearTimeout(timer)
  window.clearTimeout(uiTimer)
  observer?.disconnect()
  observer = null
  visibility?.disconnect()
  visibility = null
  window.removeEventListener('sireader:bookshelf-updated', scheduleReload)
  window.removeEventListener('sireader:rss-updated', refreshRssBadge)
  window.removeEventListener('sireader:storage-changed', scheduleReload)
  window.removeEventListener('sireader:marks-updated', scheduleReload)
  window.removeEventListener('sireader:overview-source', onOverviewSource)
  window.removeEventListener('sireader:weread-updated', onWereadUpdated)
  window.removeEventListener('sireaderSettingsUpdated', onSettingsUpdated)
  document.removeEventListener('fullscreenchange', syncFullscreen)
})
</script>

<style scoped>
.ov-root {
  --ov-ok: #2aa775;
  --ov-track: var(--b3-theme-surface-lighter, #eef1f5);
  position: relative; display: flex; flex-direction: column; align-items: stretch;
  height: 100%; width: 100%; min-height: 0; background: var(--b3-theme-background);
}

.ov-top { height: 52px; flex: 0 0 auto; width: 100%; box-sizing: border-box; display: flex; align-items: center; gap: 9px; padding: 0 16px; border-bottom: 1px solid var(--b3-border-color); }
.ov-brand { display: flex; align-items: center; gap: 7px; flex: 0 0 auto; }
.ov-logo { width: 17px; height: 17px; color: var(--b3-theme-primary); }
.ov-brand b { font-size: 12.5px; font-weight: 700; color: var(--b3-theme-on-background); letter-spacing: .2px; }
.ov-month { font-size: 10.5px; color: var(--b3-theme-on-surface-variant); white-space: nowrap; }

.ov-source, .ov-seg { display: flex; align-items: center; gap: 2px; padding: 2px; border-radius: 7px; background: var(--b3-theme-surface); flex: 0 0 auto; }
.ov-source button, .ov-seg button { display: flex; align-items: center; gap: 5px; border: 0; background: transparent; cursor: pointer; font: inherit; font-size: 10.5px; color: var(--b3-theme-on-surface-variant); padding: 3px 9px; border-radius: 4px; white-space: nowrap; }
.ov-source button em, .ov-seg button em { font-style: normal; font-size: 9px; opacity: .75; font-variant-numeric: tabular-nums; }
.ov-source button.on, .ov-seg button.on { background: var(--b3-theme-background); color: var(--b3-theme-on-background); font-weight: 700; box-shadow: 0 1px 2px rgba(16, 24, 40, .09); }
.ov-source button.on em, .ov-seg button.on em { color: var(--b3-theme-primary); opacity: 1; }
.ov-source button:disabled { opacity: .45; cursor: default; }

.ov-sp { flex: 1; }

.ov-search { flex: 0 1 240px; min-width: 110px; height: 28px; display: flex; align-items: center; gap: 6px; padding: 0 9px; border-radius: 7px; background: var(--ov-track); color: var(--b3-theme-on-surface-variant); }
.ov-search svg { width: 13px; height: 13px; flex: 0 0 auto; }
.ov-search input { flex: 1; min-width: 0; border: 0; background: transparent; font: inherit; font-size: 12.5px; color: var(--b3-theme-on-background); outline: none; }
.ov-search input::placeholder { color: var(--b3-theme-on-surface-variant); opacity: .8; }
.ov-clear { border: 0; background: transparent; padding: 0; cursor: pointer; color: inherit; display: grid; place-items: center; }
.ov-clear svg { width: 11px; height: 11px; }

.ov-root button svg { width: 13px; height: 13px; flex: 0 0 auto; }

.ov-iconbtn { width: 27px; height: 27px; flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: center; padding: 0; border: 0; border-radius: 7px; background: transparent; color: var(--b3-theme-on-surface-variant); cursor: pointer; }
.ov-iconbtn:hover { background: var(--b3-list-hover); color: var(--b3-theme-primary); }

.ov-batch-btn { height: 27px; padding: 0 10px; border-radius: 7px; cursor: pointer; flex: 0 0 auto; border: 1px solid var(--b3-border-color); background: var(--b3-theme-background); font: inherit; font-size: 12.5px; color: var(--b3-theme-on-surface-variant); display: flex; align-items: center; gap: 4px; white-space: nowrap; }
.ov-batch-btn:hover { border-color: var(--b3-theme-primary); color: var(--b3-theme-primary); }
.ov-batch-btn.on { border-color: var(--b3-theme-primary); background: var(--b3-theme-primary-lightest); color: var(--b3-theme-primary); font-weight: 600; }

.ov-import { height: 27px; padding: 0 11px; border: 0; border-radius: 7px; cursor: pointer; flex: 0 0 auto; background: var(--b3-theme-primary); color: #fff; font: inherit; font-size: 12.5px; font-weight: 600; display: flex; align-items: center; gap: 5px; white-space: nowrap; }

.ov-toolbar { height: 42px; flex: 0 0 auto; display: flex; align-items: center; gap: 8px; padding: 0 16px; border-bottom: 1px solid var(--b3-border-color); overflow: hidden; }

.ov-sorts { display: flex; align-items: center; gap: 2px; min-width: 0; overflow: hidden; }
.ov-sort { display: flex; align-items: center; gap: 3px; height: 22px; padding: 0 7px; border: 0; border-radius: 4px; background: transparent; font: inherit; font-size: 10.5px; color: var(--b3-theme-on-surface-variant); cursor: pointer; white-space: nowrap; }
.ov-sort:hover { background: var(--b3-list-hover); }
.ov-sort.on { color: var(--b3-theme-primary); background: var(--b3-theme-primary-lightest); font-weight: 600; }
.ov-sort-arrow { width: 9px; height: 9px; }

.ov-chip { height: 24px; padding: 0 8px; border-radius: 7px; border: 1px solid var(--b3-border-color); background: var(--b3-theme-background); font: inherit; font-size: 10.5px; color: var(--b3-theme-on-surface-variant); display: flex; align-items: center; gap: 4px; white-space: nowrap; cursor: pointer; flex: 0 0 auto; }
.ov-chip svg { width: 12px; height: 12px; }
.ov-chip:hover { color: var(--b3-theme-primary); }
.ov-chip.on { border-color: var(--b3-theme-primary); color: var(--b3-theme-primary); background: var(--b3-theme-primary-lightest); font-weight: 600; }
.ov-dot { min-width: 13px; height: 13px; border-radius: 7px; background: var(--b3-theme-primary); color: #fff; font-size: 9px; font-weight: 700; display: grid; place-items: center; padding: 0 3px; }

.ov-views { display: flex; align-items: center; gap: 1px; padding: 2px; border-radius: 7px; background: var(--b3-theme-surface); flex: 0 0 auto; }
.ov-view { width: 24px; height: 22px; border: 0; border-radius: 4px; background: transparent; display: grid; place-items: center; color: var(--b3-theme-on-surface-variant); cursor: pointer; }
.ov-view svg { width: 14px; height: 14px; }
.ov-view:hover { color: var(--b3-theme-on-background); }
.ov-view.on { background: var(--b3-theme-background); color: var(--b3-theme-primary); box-shadow: 0 1px 2px rgba(16, 24, 40, .1); }

.ov-bulk { flex: 0 0 auto; display: flex; align-items: center; gap: 6px; padding: 5px 16px; border-bottom: 1px solid var(--b3-border-color); background: var(--b3-theme-primary-lightest); flex-wrap: wrap; }
.ov-bulk b { font-size: 10.5px; font-weight: 700; color: var(--b3-theme-primary); margin-right: 4px; }
.ov-bulk-btn { height: 22px; padding: 0 8px; border-radius: 4px; cursor: pointer; border: 1px solid var(--b3-border-color); background: var(--b3-theme-background); font: inherit; font-size: 10.5px; color: var(--b3-theme-on-surface-variant); white-space: nowrap; }
.ov-bulk-btn:hover { border-color: var(--b3-theme-primary); color: var(--b3-theme-primary); }
.ov-bulk-btn.is-danger:hover { border-color: #d23f31; color: #d23f31; }
.ov-sep-line { width: 1px; height: 14px; background: var(--b3-border-color); margin: 0 2px; }
.ov-bulk-select { height: 22px; border-radius: 4px; border: 1px solid var(--b3-border-color); background: var(--b3-theme-background); font: inherit; font-size: 10.5px; color: var(--b3-theme-on-surface-variant); padding: 0 4px; }

.ov-groups { height: 38px; flex: 0 0 auto; display: flex; align-items: center; gap: 6px; padding: 0 16px; border-bottom: 1px solid var(--b3-border-color); overflow-x: auto; overflow-y: hidden; }
.ov-groups::-webkit-scrollbar { height: 5px; }
.ov-groups::-webkit-scrollbar-thumb { background: var(--b3-border-color); border-radius: 4px; }
.ov-groups-label { font-size: 9px; color: var(--b3-theme-on-surface-variant); flex: 0 0 auto; }
.ov-gchip { flex: 0 0 auto; height: 24px; padding: 0 9px; border-radius: 4px; cursor: pointer; border: 1px solid var(--b3-border-color); background: var(--b3-theme-background); font: inherit; font-size: 10.5px; color: var(--b3-theme-on-surface-variant); display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
.ov-gchip svg { width: 11px; height: 11px; opacity: .8; }
.ov-gchip em { font-style: normal; font-size: 9px; opacity: .7; font-variant-numeric: tabular-nums; }
.ov-gchip:hover { border-color: var(--b3-theme-primary); color: var(--b3-theme-primary); }
.ov-gchip.on { border-color: var(--b3-theme-primary); background: var(--b3-theme-primary-lightest); color: var(--b3-theme-primary); font-weight: 600; }
.ov-gchip.is-smart { border-style: dashed; }
.ov-gadd { flex: 0 0 auto; height: 24px; padding: 0 9px; border-radius: 4px; cursor: pointer; border: 1px dashed var(--b3-border-color); background: transparent; font: inherit; font-size: 10.5px; color: var(--b3-theme-on-surface-variant); display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
.ov-gadd svg { width: 11px; height: 11px; }
.ov-gadd:hover { border-color: var(--b3-theme-primary); color: var(--b3-theme-primary); }

.ov-wall-wrap { flex: 1; min-height: 120px; padding: 0 16px; overflow: hidden; display: flex; flex-direction: column; }
.ov-wall-wrap.is-drag { outline: 2px dashed var(--b3-theme-primary); outline-offset: -6px; border-radius: 7px; }
.ov-wall-wrap.is-scroll { overflow-y: auto; overflow-x: hidden; }
.ov-wall-wrap::-webkit-scrollbar { width: 6px; }
.ov-wall-wrap::-webkit-scrollbar-thumb { background: var(--b3-border-color); border-radius: 4px; }
.ov-wall-wrap :deep(.bs-view) { height: 100%; }
.ov-wall-wrap :deep(.bs-list) { display: grid; grid-template-columns: repeat(auto-fit, minmax(420px, 1fr)); gap: 2px 22px; align-content: start; }
.ov-wall-wrap :deep(.bs-list .b3-list-item) { margin: 0; }
.ov-wall-head { flex: 0 0 auto; min-height: 30px; margin-top: 8px; padding: 4px 0; display: flex; align-items: center; gap: 8px; color: var(--b3-theme-on-surface-variant); font-size: 10.5px; }
.ov-wall-head b { font-size: 10.5px; color: var(--b3-theme-on-background); font-weight: 700; }
.ov-hint { font-size: 9px; color: var(--b3-theme-primary); }
.ov-mat-seg { display: inline-flex; align-items: center; padding: 1.5px; border-radius: 6px; background: var(--b3-theme-surface); border: 1px solid var(--b3-border-color); gap: 2px; }
.ov-mat-seg button { height: 18px; padding: 0 7px; border: 0; border-radius: 4px; background: transparent; color: var(--b3-theme-on-surface-variant); font: inherit; font-size: 10px; line-height: 18px; cursor: pointer; transition: background .15s, color .15s; }
.ov-mat-seg button:hover { color: var(--b3-theme-on-background); }
.ov-mat-seg button.on { background: var(--b3-theme-background); color: var(--b3-theme-primary); font-weight: 600; box-shadow: 0 1px 2px rgba(0, 0, 0, .08); }

.ov-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; height: 100%; color: var(--b3-theme-on-surface-variant); font-size: 12.5px; }

.ov-bottom { flex: 0 0 auto; display: flex; gap: 8px; margin: 0 12px 8px; }
.ov-card { display: flex; align-items: center; gap: 10px; padding: 9px 12px; border: 1px solid var(--b3-border-color); border-radius: 10px; background: var(--b3-theme-surface); box-shadow: 0 1px 2px rgba(16, 24, 40, .04); min-width: 0; }
.ov-now { position: relative; flex: 1 1 44%; }
.ov-cover { width: 32px; height: 46px; border-radius: 4px; overflow: hidden; flex: 0 0 auto; box-shadow: 0 3px 8px -3px rgba(16, 24, 40, .5); }
.ov-cover img { width: 100%; height: 100%; object-fit: cover; display: block; }
.ov-now-info { min-width: 0; flex: 1; }
.ov-k { font-size: 9px; color: var(--b3-theme-on-surface-variant); }
.ov-now-title { margin-top: 1px; font-size: 12.5px; font-weight: 700; color: var(--b3-theme-on-background); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ov-now-sub { margin-top: 3px; display: flex; align-items: center; gap: 5px; font-size: 10.5px; color: var(--b3-theme-on-surface-variant); white-space: nowrap; overflow: hidden; }
.ov-tag { height: 14px; padding: 0 4px; border-radius: 4px; background: var(--b3-theme-background); border: 1px solid var(--b3-border-color); font-size: 9px; line-height: 12px; font-weight: 600; }
.ov-tag.is-reading { border-color: transparent; background: var(--b3-theme-primary-lightest); color: var(--b3-theme-primary); }
.ov-tag.is-done { border-color: transparent; background: rgba(42, 167, 117, .12); color: var(--ov-ok); }
.ov-now-actions { display: flex; align-items: center; gap: 8px; flex: 0 0 auto; }
.ov-now-bar { position: absolute; left: 44px; right: 12px; bottom: 4px; height: 2px; border-radius: 4px; overflow: hidden; background: var(--ov-track); }
.ov-now-bar span { display: block; height: 100%; border-radius: 4px; }

.ov-goal { flex: 1 1 56%; gap: 14px; }
.ov-goal-left { display: flex; align-items: center; gap: 10px; flex: 0 0 auto; }
.ov-ring { width: 52px; height: 52px; border-radius: 50%; display: grid; place-items: center; flex: 0 0 auto; }
.ov-ring-inner { width: 40px; height: 40px; border-radius: 50%; background: var(--b3-theme-surface); display: grid; place-items: center; }
.ov-ring-inner b { font-size: 12.5px; font-weight: 700; color: var(--b3-theme-on-background); font-variant-numeric: tabular-nums; }
.ov-ring-inner b em { font-style: normal; font-size: 9px; color: var(--b3-theme-on-surface-variant); margin-left: 1px; }
.ov-goal-text { min-width: 0; }
.ov-goal-value { margin-top: 1px; font-size: 12.5px; font-weight: 700; color: var(--b3-theme-on-background); white-space: nowrap; }
.ov-goal-sub { margin-top: 2px; font-size: 10.5px; color: var(--b3-theme-on-surface-variant); white-space: nowrap; }
.ov-ok { color: var(--ov-ok); font-weight: 600; }
.ov-sep { opacity: .5; margin: 0 2px; }

.ov-goal-right { flex: 1; min-width: 0; }
.ov-bar-track { height: 8px; border-radius: 4px; background: var(--ov-track); overflow: hidden; }
.ov-bar-track span { display: block; height: 100%; border-radius: 4px; background: linear-gradient(90deg, #7ea8f8, var(--b3-theme-primary)); transition: width .3s ease; }
.ov-goal-meta { display: flex; gap: 10px; margin-top: 5px; font-size: 10.5px; color: var(--b3-theme-on-surface-variant); white-space: nowrap; }
.ov-targets { display: flex; gap: 4px; margin-top: 6px; }
.ov-target { height: 20px; padding: 0 7px; border-radius: 4px; cursor: pointer; border: 1px solid var(--b3-border-color); background: var(--b3-theme-background); font: inherit; font-size: 9px; color: var(--b3-theme-on-surface-variant); }
.ov-target.on { border-color: var(--b3-theme-primary); color: var(--b3-theme-primary); background: var(--b3-theme-primary-lightest); font-weight: 600; }
.ov-target--note { margin-left: auto; border-style: dashed; }

.ov-primary { height: 27px; padding: 0 11px; border: 0; border-radius: 7px; cursor: pointer; background: var(--b3-theme-primary); color: #fff; font: inherit; font-size: 12.5px; font-weight: 600; display: flex; align-items: center; gap: 4px; white-space: nowrap; }
.ov-primary svg { width: 11px; height: 11px; }
.ov-ghost { height: 27px; padding: 0 12px; border-radius: 7px; cursor: pointer; border: 1px solid var(--b3-border-color); background: var(--b3-theme-background); font: inherit; font-size: 12.5px; color: var(--b3-theme-on-surface-variant); }
.ov-pager { display: flex; align-items: center; gap: 2px; font-size: 10.5px; color: var(--b3-theme-on-surface-variant); }
.ov-pager button { width: 26px; height: 26px; border: 0; border-radius: 4px; background: transparent; color: inherit; cursor: pointer; display: grid; place-items: center; }
.ov-pager button svg { width: 14px; height: 14px; }
.ov-pager button:hover { background: var(--b3-list-hover); }
.ov-pager b { color: var(--b3-theme-on-background); font-weight: 700; }

.ov-detail, .ov-edit-head { display: flex; gap: 12px; align-items: flex-start; }
.ov-edit-head { margin-bottom: 14px; }
.ov-detail-cover, .ov-edit-cover { width: 62px; height: 86px; border-radius: 4px; overflow: hidden; flex: 0 0 auto; box-shadow: 0 4px 12px -6px rgba(16, 24, 40, .55); }
.ov-edit-cover { width: 68px; height: 96px; }
.ov-detail-cover img, .ov-edit-cover img { width: 100%; height: 100%; object-fit: cover; display: block; }
.ov-detail-meta, .ov-edit-meta { min-width: 0; flex: 1; }
.ov-detail-title { font-size: 12.5px; font-weight: 700; line-height: 1.4; color: var(--b3-theme-on-background); }
.ov-detail-author { margin-top: 3px; font-size: 10.5px; color: var(--b3-theme-on-surface-variant); }
.ov-detail-tags { margin-top: 6px; display: flex; align-items: center; gap: 6px; font-size: 10.5px; color: var(--b3-theme-on-surface-variant); }
.ov-detail-rows { margin-top: 14px; padding-top: 12px; border-top: 1px dashed var(--b3-border-color); display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 9px 12px; }
.ov-detail-rows > div { display: flex; justify-content: space-between; gap: 8px; font-size: 10.5px; color: var(--b3-theme-on-surface-variant); }
.ov-detail-rows b { color: var(--b3-theme-on-background); font-weight: 600; }

.ov-input { flex: 1; min-width: 0; }
.ov-key-box { flex: 1; min-width: 0; display: flex; align-items: center; gap: 6px; }
.ov-frow { display: flex; align-items: center; gap: 10px; margin-top: 10px; }
.ov-frow:first-child { margin-top: 0; }
.ov-lb { width: 52px; flex: 0 0 auto; font-size: 10.5px; color: var(--b3-theme-on-surface-variant); }
.ov-chips { display: flex; flex-wrap: wrap; gap: 5px; min-width: 0; }
.ov-tagbtn { height: 24px; padding: 0 9px; border-radius: 4px; cursor: pointer; border: 1px solid var(--b3-border-color); background: var(--b3-theme-background); font: inherit; font-size: 10.5px; color: var(--b3-theme-on-surface-variant); display: flex; align-items: center; gap: 4px; }
.ov-tagbtn em { font-style: normal; font-size: 9px; opacity: .7; }
.ov-tagbtn.on { border-color: var(--b3-theme-primary); color: var(--b3-theme-primary); background: var(--b3-theme-primary-lightest); font-weight: 600; }
.ov-muted { font-size: 10.5px; color: var(--b3-theme-on-surface-variant); }

.ov-ir-head { display: flex; align-items: center; gap: 8px; margin-bottom: 12px; }
.ov-ir-list { display: flex; flex-direction: column; gap: 6px; max-height: 280px; overflow-y: auto; }
.ov-ir-item { display: flex; align-items: center; gap: 8px; padding: 7px 10px; border-radius: 7px; border: 1px solid var(--b3-border-color); background: var(--b3-theme-surface); }
.ov-ir-info { flex: 1; min-width: 0; cursor: pointer; }
.ov-ir-title { font-size: 12px; font-weight: 600; color: var(--b3-theme-on-background); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ov-ir-info:hover .ov-ir-title { color: var(--b3-theme-primary); }
.ov-ir-meta { margin-top: 2px; display: flex; align-items: center; gap: 5px; font-size: 10px; color: var(--b3-theme-on-surface-variant); }
.ov-ir-due { color: var(--b3-theme-primary); font-weight: 600; }
.ov-ir-slider { width: 80px; flex: 0 0 auto; }
.ov-ir-empty { padding: 18px 0; text-align: center; font-size: 11.5px; color: var(--b3-theme-on-surface-variant); }
.ov-ir-add { margin-top: 12px; padding-top: 10px; border-top: 1px dashed var(--b3-border-color); }
.ov-ir-chips { margin-top: 6px; max-height: 88px; overflow-y: auto; }
</style>
