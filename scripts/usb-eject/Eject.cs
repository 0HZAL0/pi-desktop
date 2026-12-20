using System;
using System.IO;
using System.Diagnostics;
using System.Drawing;
using System.Collections.Generic;
using System.Linq;
using System.Management;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

internal static class Eject {
    const string Title = "安全弹出 U 盘";
    static readonly string Temp = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Temp");
    static readonly Process Self = Process.GetCurrentProcess();
    static readonly string FileName = Self.MainModule.FileName;
    static string Worker(string id) {return Path.Combine(Temp,"PiEject-"+id+".exe");}
    static void Notice(string text,MessageBoxIcon icon) {
        MessageBox.Show(text,Title,MessageBoxButtons.OK,icon);
    }

    [STAThread]
    static int Main(string[] args) {
        Application.EnableVisualStyles();
        string cleanup=null;
        try {
            if(args.Length==4 && args[0]=="--worker") {
                string id=Guid.ParseExact(args[1],"N").ToString("N");
                if(!String.Equals(Worker(id),FileName,StringComparison.OrdinalIgnoreCase)) return 2;
                cleanup=id;
                Run(id,Int32.Parse(args[2]),Int32.Parse(args[3]));
                return 0;
            }
            if(args.Length==0) return Launch(0);
            if(args.Length==2 && args[0]=="--pi" && Int32.Parse(args[1])>0) return Launch(Int32.Parse(args[1]));
            return 2;
        } catch(Exception e) {
            if(args.Length!=2) Notice("未确认安全弹出，请勿拔出。\n\n"+e.Message,MessageBoxIcon.Warning);
            return 1;
        } finally {if(cleanup!=null) Cleanup(cleanup);}
    }
    static int Launch(int pi) {
        if(!String.Equals(Path.GetPathRoot(Temp),Path.GetPathRoot(Environment.SystemDirectory),StringComparison.OrdinalIgnoreCase)
            || Path.GetPathRoot(Temp).Equals(Path.GetPathRoot(FileName),StringComparison.OrdinalIgnoreCase))
            throw new IOException("请从目标 U 盘运行，且确保本机临时目录可用。");
        Directory.CreateDirectory(Temp);
        string id=Guid.NewGuid().ToString("N");
        using(var ready=new EventWaitHandle(false,EventResetMode.AutoReset,"Local\\PiEject"+id)) {
            File.Copy(FileName,Worker(id),false);
            try {
                using(var child=Process.Start(new ProcessStartInfo(Worker(id),"--worker "+id+" "+Self.Id+" "+pi){
                    WorkingDirectory=Temp, UseShellExecute=false, CreateNoWindow=true})) {
                    for(int i=0;i<150;i++) {
                        if(ready.WaitOne(100)) return 0; // Only a handoff. Never a removal receipt.
                        if(child.HasExited) return 1;
                    }
                    throw new IOException("弹出助手启动超时。");
                }
            } catch { try {File.Delete(Worker(id));} catch(IOException) {} throw; }
        }
    }
    static void Cleanup(string id) {
        // Delete only this local copy, after Windows releases the executable.
        try {
            var info=new ProcessStartInfo(Path.Combine(Environment.SystemDirectory,@"WindowsPowerShell\v1.0\powershell.exe"),
                "-NoProfile -NonInteractive -Command \"for($i=0;$i -lt 20;$i++){Start-Sleep -Milliseconds 300;try{Remove-Item -LiteralPath $env:PI_EJECT_TEMP -ErrorAction Stop;break}catch{}}\""){
                UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=Temp};
            info.EnvironmentVariables["PI_EJECT_TEMP"]=Worker(id);
            Process.Start(info).Dispose();
        } catch(Exception) { /* No removal actions depend on deleting the local helper. */ }
    }

    // Hold process handles across shutdown, so that PID reuse cannot redirect a wait.
    static List<Process> Descendants(Process pi,int launcher) {
        var children=new List<Process>();
        var parents=new Dictionary<int,DateTime>{{pi.Id,pi.StartTime}};
        using(var q=new ManagementObjectSearcher("SELECT ProcessId,ParentProcessId FROM Win32_Process"))
        using(var rows=q.Get()) {
            var links=new Dictionary<int,int>();
            foreach(ManagementObject row in rows) using(row) links[(int)(uint)row["ProcessId"]]=(int)(uint)row["ParentProcessId"];
            int count;
            do {
                count=parents.Count;
                foreach(var item in links) {
                    if(item.Key==launcher || parents.ContainsKey(item.Key) || !parents.ContainsKey(item.Value)) continue;
                    try {
                        var p=Process.GetProcessById(item.Key);
                        if(p.StartTime>=parents[item.Value] && p.Handle!=IntPtr.Zero) {
                            parents.Add(item.Key,p.StartTime);
                            children.Add(p);
                        } else p.Dispose();
                    } catch(ArgumentException) {} catch(InvalidOperationException) {} catch(System.ComponentModel.Win32Exception) {}
                }
            } while(parents.Count>count);
        }
        return children;
    }
    [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr handle,out uint code);
    static bool ExitedNormally(Process p,int timeout) {
        uint code;
        return p.WaitForExit(timeout) && GetExitCodeProcess(p.Handle,out code) && code==0;
    }
    static void Run(string id,int launcher,int piId) {
        using(var source=Process.GetProcessById(launcher))
        using(var pi=piId==0?null:Process.GetProcessById(piId))
        using(var ready=EventWaitHandle.OpenExisting("Local\\PiEject"+id)) {
            string original=source.MainModule.FileName;
            if(source.Handle==IntPtr.Zero || (pi!=null && pi.Handle==IntPtr.Zero))
                throw new IOException("无法确认启动进程。");
            if(pi!=null && !String.Equals(pi.MainModule.FileName,Path.Combine(Path.GetDirectoryName(original),"Pi Desktop.exe"),StringComparison.OrdinalIgnoreCase))
                throw new IOException("应用位置不匹配。");
            var target=new UsbTarget(original);
            var tracked=pi==null?new List<Process>():Descendants(pi,launcher);
            using(var mutex=new Mutex(false,"Local\\PiUsbEject-"+target.Root[0])) {
                try {if(!mutex.WaitOne(0)) throw new IOException("该盘已有弹出任务，请查看已有窗口。");}
                catch(AbandonedMutexException) {}
                ready.Set();
                if(!ExitedNormally(source,20000)) throw new IOException("启动程序未正常退出。");
                if(pi!=null && !ExitedNormally(pi,60000)) throw new IOException("Pi 未正常退出，请检查任务和保存状态。");
                for(int i=0;i<50 && tracked.Any(p=>!p.HasExited);i++) Thread.Sleep(100);
                Attempt(target,tracked);
            }
        }
    }
    static void Attempt(UsbTarget target,List<Process> tracked) {
        string reason=null;
        while(true) {
            target.Verify();
            bool partial;
            var ids=new HashSet<int>(Blockers.Find(target,out partial));
            foreach(var p in tracked) if(!p.HasExited) ids.Add(p.Id);
            var users=new List<Owner>();
            foreach(int pid in ids) {
                try {users.Add(new Owner(Process.GetProcessById(pid)));}
                catch(ArgumentException) {} catch(InvalidOperationException) {}
            }
            if(reason==null && !users.Any(u=>!u.Shell)) {
                reason=target.Request();
                if(reason==null) {
                    Notice(target.Root+" 已安全弹出，现在可以拔出 U 盘。",MessageBoxIcon.Information);
                    return;
                }
                continue;
            }
            if(!Review(target,users,partial,reason,tracked)) return;
            reason=null;
        }
    }
    sealed class Owner {
        internal Process App;
        internal bool Shell, CanClose;
        internal string Label;
        internal Owner(Process p) {
            App=p;
            string name=p.ProcessName;
            Shell=name.Equals("explorer",StringComparison.OrdinalIgnoreCase);
            Label=name+"  ·  PID "+p.Id;
            try {
                CanClose=!Shell && !name.Equals("Pi Desktop",StringComparison.OrdinalIgnoreCase)
                    && p.SessionId==Self.SessionId && p.MainWindowHandle!=IntPtr.Zero
                    && !p.MainModule.FileName.StartsWith(Environment.GetFolderPath(Environment.SpecialFolder.Windows)+@"\",StringComparison.OrdinalIgnoreCase)
                    && p.Handle!=IntPtr.Zero;
            } catch(System.ComponentModel.Win32Exception) {}
        }
        public override string ToString() {return Label+(CanClose?"":"  （请手动处理）");}
    }
    static bool Review(UsbTarget target,List<Owner> users,bool partial,string reason,List<Process> tracked) {
        using(var form=new Form{Text=Title+"  ·  "+target.Root,StartPosition=FormStartPosition.CenterScreen,
            ClientSize=new Size(540,362),FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false,
            Font=new Font("Microsoft YaHei UI",10),AutoScaleMode=AutoScaleMode.Dpi}) {
            var list=new CheckedListBox{Left=20,Top=95,Width=500,Height=155,CheckOnClick=true,IntegralHeight=false,HorizontalScrollbar=true};
            foreach(var u in users.OrderByDescending(u=>u.CanClose)) list.Items.Add(u);
            var close=new Button{Left=116,Top=308,Width=180,Height=36,Text="关闭所选并重试",Enabled=false,DialogResult=DialogResult.Yes};
            var retry=new Button{Left=306,Top=308,Width=104,Height=36,Text="重试",DialogResult=DialogResult.Retry};
            var cancel=new Button{Left=420,Top=308,Width=100,Height=36,Text="取消",DialogResult=DialogResult.Cancel};
            list.ItemCheck+=(sender,e)=>{
                if(!((Owner)list.Items[e.Index]).CanClose) e.NewValue=CheckState.Unchecked;
                close.Enabled=list.CheckedItems.Count+(e.NewValue==CheckState.Checked?1:0)-(e.CurrentValue==CheckState.Checked?1:0)>0;
            };
            form.Controls.AddRange(new Control[]{
                new Label{Left=20,Top=15,Width=500,Height=76,Text="尚未弹出，请勿拔出。请先保存文件，完成复制和下载。\n"+
                    (reason??"以下程序正在访问 U 盘或仍在运行。Pi 请在便携版设置中退出。")},
                list,new Label{Left=20,Top=255,Width=500,Height=50,Text=(partial?"扫描未完成。":"仅显示可识别的程序。")+
                    "只请求正常关闭所选窗口，若提示保存请先处理。\n没有列出的占用请手动关闭后重试。"},close,retry,cancel});
            form.CancelButton=cancel;
            var result=form.ShowDialog();
            if(result==DialogResult.Retry) return true;
            if(result!=DialogResult.Yes) return false;
            target.Verify();
            bool incomplete;
            var current=Blockers.Find(target,out incomplete);
            foreach(Owner u in list.CheckedItems) {
                try {
                    if(u.CanClose && !u.App.HasExited && (current.Contains(u.App.Id) ||
                        tracked.Any(p=>p.Id==u.App.Id && !p.HasExited))) u.App.CloseMainWindow();
                } catch(InvalidOperationException) {} catch(System.ComponentModel.Win32Exception) {}
            }
            Thread.Sleep(1000);
            return true;
        }
    }
}
