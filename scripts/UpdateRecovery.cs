// One-shot, per-user recovery for upgrades from verified x64 releases.
// No startup entry, elevation request or network access. Never run an unverified cache.
using System;
using System.IO;
using System.Diagnostics;
using System.Security.Cryptography;
using System.Threading;
using Microsoft.Win32;

internal static class UpdateRecovery {
    static readonly System.Collections.Generic.Dictionary<string,System.Collections.Generic.Dictionary<string,string>> Releases = LoadReleases();
    static System.Collections.Generic.Dictionary<string,System.Collections.Generic.Dictionary<string,string>> LoadReleases() {
        using(var input=new StreamReader(typeof(UpdateRecovery).Assembly.GetManifestResourceStream("baselines.json"))) {
            return new System.Web.Script.Serialization.JavaScriptSerializer().Deserialize<System.Collections.Generic.Dictionary<string,System.Collections.Generic.Dictionary<string,string>>>(input.ReadToEnd());
        }
    }
    static readonly string Here = AppDomain.CurrentDomain.BaseDirectory;
    static readonly string Log = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "pi-workspace-updater", "recovery.log");
    static void Record(string state) {
        try { File.AppendAllText(Log, DateTime.UtcNow.ToString("o")+" "+state+Environment.NewLine); } catch {}
    }
    static bool Matches(Stream file, string expected) {
        using(var sha=SHA256.Create())
            return BitConverter.ToString(sha.ComputeHash(file)).Replace("-","").ToLowerInvariant()==expected;
    }
    static bool HashFile(string exe,string hash) {
        if (!File.Exists(exe)) return false;
        using(var f=File.OpenRead(exe)) return Matches(f, hash);
    }
    static string Registered(string key) {
        using(var k=Registry.CurrentUser.OpenSubKey(key))
            return k==null ? null : k.GetValue("DisplayVersion") as string;
    }
    static bool Complete(string dir,string version) {
        System.Collections.Generic.Dictionary<string,string> hashes;
        bool old=Releases.TryGetValue(version,out hashes);
        string app=Path.Combine(dir,"resources","app");
        string desktop=Path.Combine(app,"desktop");
        string exe=Path.Combine(dir,"Pi Desktop.exe");
        string pkg=Path.Combine(app,"package.json");
        try {
            if(!File.Exists(exe)||!File.Exists(pkg)||!File.Exists(Path.Combine(dir,"Uninstall Pi Desktop.exe")))return false;
            if(old&&(!HashFile(exe,hashes["Pi Desktop.exe"])||!HashFile(pkg,hashes["resources/app/package.json"])))return false;
            var data=new System.Web.Script.Serialization.JavaScriptSerializer().Deserialize<System.Collections.Generic.Dictionary<string,object>>(File.ReadAllText(pkg));
            return (string)data["version"]==version && (string)data["main"]=="desktop/main.cjs" &&
                HashFile(Path.Combine(desktop,"main.cjs"),old?hashes["resources/app/desktop/main.cjs"]:"HASH_main.cjs") &&
                HashFile(Path.Combine(desktop,"index.html"),old?hashes["resources/app/desktop/index.html"]:"HASH_index.html") &&
                HashFile(Path.Combine(desktop,"ui.js"),old?hashes["resources/app/desktop/ui.js"]:"HASH_ui.js");
        } catch { return false; }
    }
    static bool Running(string file) {
        foreach(var p in Process.GetProcessesByName(Path.GetFileNameWithoutExtension(file)))using(p){
            try { if(!p.HasExited&&String.Equals(p.MainModule.FileName,file,StringComparison.OrdinalIgnoreCase))return true; }
            catch(InvalidOperationException){} catch(System.ComponentModel.Win32Exception){}
        }
        return false;
    }
    // Only retire matching files introduced by this installer. Never follow a junction
    // or remove a file already present when the old application was verified.
    static bool SafePath(string file) {
        for(string p=file;p!=null;p=Path.GetDirectoryName(p)) {
            if((File.Exists(p)||Directory.Exists(p))&&(File.GetAttributes(p)&FileAttributes.ReparsePoint)!=0)return false;
        }
        return true;
    }
    static System.Collections.Generic.List<string> NewFiles(string dir,string previous) {
        var result=new System.Collections.Generic.List<string>();
        string root=Path.Combine(dir,"resources","app","desktop");
        using(var input=new StreamReader(typeof(UpdateRecovery).Assembly.GetManifestResourceStream("desktop-"+previous+".txt"))) {
            string line;
            while((line=input.ReadLine())!=null) {
                string file=Path.Combine(root,line.Substring(65));
                if(!File.Exists(file)&&SafePath(file))result.Add(line.Substring(0,64)+file);
            }
        }
        return result;
    }
    static void RetireNewFiles(System.Collections.Generic.List<string> files) {
        foreach(string row in files){
            string file=row.Substring(64);
            if(!File.Exists(file))continue;
            if(!SafePath(file)||!HashFile(file,row.Substring(0,64)))throw new InvalidDataException();
            File.Delete(file);
        }
    }
    static int Main(string[] args) {
        string backup=null;
        bool armed=false;
        try {
            if(args.Length!=5) return 2;
            using(var installer=Process.GetProcessById(int.Parse(args[0]))) {
                string dir=Path.GetFullPath(args[1]), cache=Path.GetFullPath(args[2]), key=args[3], next=args[4];
                if(!String.Equals(dir,args[1],StringComparison.OrdinalIgnoreCase) || dir.Contains("\"") ||
                    !key.StartsWith(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\",StringComparison.OrdinalIgnoreCase) ||
                    next!="TARGET_VERSION") throw new InvalidDataException();
                string previous=Registered(key);
                if(previous==null||!Releases.ContainsKey(previous)||!Complete(dir,previous))throw new InvalidDataException();
                backup=Path.Combine(Path.GetDirectoryName(cache),"rollback-"+Guid.NewGuid().ToString("N")+".exe");
                File.Copy(cache,backup,false);
                using(var held=new FileStream(backup,FileMode.Open,FileAccess.Read,FileShare.Read)) {
                    if(!Matches(held,Releases[previous]["installer"]) || installer.HasExited) throw new InvalidDataException();
                    var additions=NewFiles(dir,previous);
                    Record("armed");
                    File.WriteAllText(Path.Combine(Here,"armed"),"");
                    armed=true;
                    while(!installer.WaitForExit(100)) {
                        if(File.Exists(Path.Combine(Here,"committed")) && Registered(key)==next && Complete(dir,next)) {
                            Record("committed");return 0;
                        }
                    }
                    // The old NSIS uninstaller is a separate process. Do not race it.
                    for(int i=0;Running(Path.Combine(Here,"old-uninstaller.exe"))||Running(Path.Combine(dir,"Uninstall Pi Desktop.exe"));i++) {
                        if(i>=720) throw new TimeoutException();
                        Thread.Sleep(250);
                    }
                    string current=Registered(key);
                    if(current==next && Complete(dir,next)) {Record("committed");return 0;}
                    if(current==previous && Complete(dir,previous)) {Record("unchanged");return 0;}
                    if(current!=null && current!=previous) throw new InvalidDataException();
                    Record("recovering");
                    var info=new ProcessStartInfo(backup,"/S /currentuser /D="+dir) {
                        UseShellExecute=false, CreateNoWindow=true, WorkingDirectory=Path.GetDirectoryName(cache)
                    };
                    using(var repair=Process.Start(info)) {
                        if(!repair.WaitForExit(900000) || repair.ExitCode!=0 || Registered(key)!=previous || !Complete(dir,previous))
                            throw new InvalidOperationException();
                    }
                    RetireNewFiles(additions);
                    Record("restored");
                    return 0;
                }
            }
        } catch(Exception e) {
            Record((armed?"recovery-failed ":"rejected ")+e.GetType().Name);
            if(armed&&backup!=null) { Record("recovery-failed retained "+backup);backup=null; }
            if(!armed) try { File.WriteAllText(Path.Combine(Here,"rejected"),""); } catch {}
            return 1;
        } finally {
            if(backup!=null) try {File.Delete(backup);} catch {}
        }
    }
}
