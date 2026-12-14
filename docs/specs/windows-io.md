# Windows ローカル IO と C16

Status: Phase 3 必須条件。Core・Projectの時間、保存形式、公開範囲、通信認可は共通。

## 契約と選定

tools の RootReader.create は選択済みディレクトリを保持し、read はその能力から相対名を辿り、close は能力を解放する。呼出元は finally で閉じる。LinuxReader は従来の /proc/self/fd、O_NOFOLLOW、O_DIRECTORY、最終 O_NONBLOCK、fstat と前後照合を維持する。WindowsReader は win32 x64 の Node 24 / 26 から Node-API 8 の小さなアドオンを呼ぶ。発表中の読込みは初期準備時、保存は明示操作時の同期 IO。大きい保存はイベントループを占有する。

- Node の通常のパス API だけでは親ハンドル基準の相対 open と reparse 拒否を同一操作にできない。realpath と再 open の間の差替えを許容しない。
- 別プロセス方式はクラッシュを分離できるが、能力の所有、IPC、起動と終了の管理が増える。今回は [Node-API](https://nodejs.org/api/n-api.html) の固定 ABI を選択した。C++の不具合は Node プロセスに及ぶため、OS境界に限定し、型タグ付きハンドル・明示解放・finalizer・RAII を併用する。
- native/ntfs.cc は Windows SDK、MSVC x64、Node 24.22.3 の headers と node.lib を使用する。依存を追加する install script はない。ツールセットと SDK は runner 更新で変わり得る。ビット単位の再現性は保証しない。ビルド手順と使用方法は [発表手順](../present.md) を参照。

## 対応範囲

ローカル固定 NTFS、通常のドライブ絶対パスまたは作業ディレクトリからの相対パスを使う。CLI ではスラッシュ、バックスラッシュ、先頭の ./、日本語、空白を許可する。ドライブ相対、単独のルート区切り、UNC、デバイス名前空間、代替ストリーム、制御文字、不正 UTF-16、親参照、予約名、末尾の点と空白を拒否する。Project 内の素材・分割ファイルは引き続き Project v1 の正規 ASCII 相対名と / を使う。OS の大文字小文字の照合を使用し、Unicode の置換や正規化を行わない。同期ストレージなどの reparse point は通常のローカルフォルダーに実体をコピーしてから利用する。

ドライブマッピング、実行ファイルとリポジトリ、OS、アカウントは信頼する。ドライブルートのディスク種別、NTFSと永続ACLを確認し、以後は [NtCreateFile](https://learn.microsoft.com/en-us/windows/win32/api/winternl/nf-winternl-ntcreatefile) の RootDirectory と単一成分名を指定する。各段階で FILE_OPEN_REPARSE_POINT を使い、実ハンドルの属性を確認する。junction、symlink、その他の reparse、device、型違い、複数リンクのファイルを拒否する。root 名を差し替えられても既存の能力は開いた対象を参照する。ファイルは読み取り共有だけで開く。長さを上限と比較後に同じハンドルから読み、長さ、読んだバイト数、更新時刻とリンク数を確認する。Project内の素材にはさらに保存済みの長さ、SHA-256、MIMEと予算を適用する。

## 保存

チェックポイントには同じ確定時点の Snapshot 3 と完全 Log 3 を含める。JSON の上限は128 MiB。復元時は Project 整合、終端、Replay と状態ハッシュを照合し、新しいセッションを停止状態で開く。新規ディレクトリとファイルは作成時に現在のユーザー SID のみに許可した継承保護 DACL を渡す。管理者や同一ユーザーの侵害への防御、暗号化は保証しない。

保持した親の下で一意な名前を排他新規作成し、書込み量と FlushFileBuffers を確認する。既存対象の型を確認し、[FileRenameInformation](https://learn.microsoft.com/en-us/windows-hardware/drivers/ddi/ntifs/ns-ntifs-_file_rename_information) で同じ親の checkpoint.json に一操作で置換する。旧版の事前削除はしない。失敗時はハンドル基準で新規ファイルの削除を要求する。使用中、置換失敗、削除不能は端末に診断を出す。PNG と付随 JSON は双方を排他新規作成し、衝突時は今回作ったものだけを削除する。二ファイルの一括コミット、電源断での永続性、未保存分や強制終了時の一時ファイル回収は保証しない。

## C16 の検収

Windows ネイティブ環境で依存準備、ビルド、validate・inspect、Preview、PNG、Presenter、独立 Audience、外部 Relay、QR、HTTPS/WSS、原稿・操作・分岐、停止・救済・復旧、Snapshot/Log、NTFS 安全 IO、認証・認可・原稿秘匿、終了・資源解放を確認する。Linux の回帰も必須。CI の仮想マシンと実環境の検収を分ける。

## Phase 4 の新規保存

制作ファイルは WindowsReader が保持する親を起点に作る。assets は同じ能力から開いた子ディレクトリを保持する。publish は private DACL のランダムな一時名へ書き、FlushFileBuffers と通常ファイルの確認後、同じ親の新規名へ置換禁止で rename する。失敗時は開いた一時ファイルのハンドルに削除指定を行う。既存の checkpoint だけは専用ディレクトリの固定名への置換を継続する。PNG と metadata は従来の capture 操作を使う。複数ファイルの公開点、残存し得る依存ファイル、競合時の挙動は [制作 CLI](../cli.md) に記載する。
